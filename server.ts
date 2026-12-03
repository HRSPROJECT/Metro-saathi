import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import {
  PUNE_METRO_STATIONS,
  computeMetroRoute,
  findNearestStation,
  getStationByNameOrId,
  haversineKm,
} from './src/data/puneMetro.ts';
import {
  extractFoundItemFromPhoto,
  parseOneShotCommand,
  verifyOwnershipAnswerWithAI,
} from './server/gemini.ts';
import {
  resolvePuneLocation,
  type GeocodeMatchResult,
} from './server/geocode.ts';
import {
  extractBearerToken,
  requireRole,
  signAuthToken,
  verifyAuthToken,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  authenticateAdmin,
  authenticateCommuterUser,
  authenticateStaff,
  claimInitialAdmin,
  createFoundItemRecord,
  createLostClaimRequest,
  createStaffUser,
  createTicketRecord,
  deleteStaffUser,
  getAdminBootstrapStatus,
  getFoundItemById,
  listAllFoundItemsStaff,
  listPublicFoundItems,
  listStaffUsersPublic,
  listTicketsForUser,
  registerCommuterUser,
  reviewLostClaimRequest,
  sanitizeFoundItemForCommuter,
  saveLostAlert,
  updateFoundItemStatus,
  updateStaffUser,
} from './server/store.ts';

dotenv.config();

const PORT = 3000;
const attemptTracker: Record<string, number> = {};

function buildOriginFromGps(userLat: number, userLng: number) {
  const nearest = findNearestStation(userLat, userLng);
  const distKm = Number(nearest.distanceKm.toFixed(2));
  const accessMode: 'WALKING' | 'DRIVING' = distKm > 1.2 ? 'DRIVING' : 'WALKING';
  const walkMinutes =
    distKm > 1.2
      ? Math.max(4, Math.round(distKm * 2.8 + 2))
      : Math.max(2, Math.round(distKm * 12));

  return {
    station: nearest.station,
    originLandmark:
      distKm > 0.02
        ? {
            name: 'Your Current Location',
            formattedAddress: 'Live GPS Location',
            lat: userLat,
            lng: userLng,
            walkMinutes,
            accessMode,
            distanceKm: distKm,
          }
        : null,
  };
}

function toOriginPointFromGeo(geo: GeocodeMatchResult) {
  if (geo.distanceToStationKm <= 0.03) return null;
  return {
    name: geo.landmarkName,
    formattedAddress: geo.formattedAddress,
    lat: geo.lat,
    lng: geo.lng,
    walkMinutes: geo.minutesToStation,
    accessMode: geo.accessMode,
    distanceKm: geo.distanceToStationKm,
  };
}

function toDestPointFromGeo(geo: GeocodeMatchResult) {
  if (geo.distanceToStationKm <= 0.03) return null;
  return {
    name: geo.landmarkName,
    formattedAddress: geo.formattedAddress,
    lat: geo.lat,
    lng: geo.lng,
    walkMinutes: geo.minutesToStation,
    accessMode: geo.accessMode,
    distanceKm: geo.distanceToStationKm,
  };
}

interface CachedStreetRoute {
  expiresAt: number;
  data: {
    source: 'osrm' | 'fallback';
    coords: [number, number][];
    distanceKm: number;
    minutes: number;
    viaRoad?: string;
    steps: Array<{
      instruction: string;
      distanceMeters: number;
      durationMinutes: number;
      maneuverType: string;
      modifier?: string;
      roadName?: string;
    }>;
  };
}

const STREET_ROUTE_CACHE = new Map<string, CachedStreetRoute>();
const STREET_CACHE_TTL_MS = 15 * 60 * 1000;
let osrmCooldownUntil = 0;

function formatOsrmStepText(
  step: { name?: string; maneuver?: { type?: string; modifier?: string } },
  destName: string
): string {
  const mType = step.maneuver?.type || 'continue';
  const mod = step.maneuver?.modifier ? `${step.maneuver.modifier} ` : '';
  const road = step.name?.trim() ? ` onto ${step.name.trim()}` : '';
  if (mType === 'depart') return `Head ${mod || 'forward'}${road}`;
  if (mType === 'arrive') return `Arrive at ${destName}`;
  if (mType === 'turn') return `Turn ${mod || 'ahead'}${road}`;
  if (mType === 'new name') return `Continue${road}`;
  if (mType === 'fork') return `Keep ${mod || 'straight'}${road}`;
  if (mType === 'roundabout' || mType === 'rotary') return `Take roundabout${road}`;
  if (mType === 'end of road') return `At end of road, turn ${mod || 'ahead'}${road}`;
  return `Continue ${mod}${road}`.trim();
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'Metro Saathi API' });
  });

  // 0. Authentication & Single-Admin / Staff RBAC Endpoints
  app.get('/api/auth/status', (_req, res) => {
    const status = getAdminBootstrapStatus();
    const supabaseConfigured = Boolean(
      process.env.VITE_SUPABASE_URL &&
        process.env.VITE_SUPABASE_ANON_KEY &&
        process.env.VITE_SUPABASE_URL.startsWith('http')
    );
    res.json({
      adminClaimed: status.adminClaimed,
      usingEnvAdminPasscode: status.usingEnvAdminPasscode,
      adminUsernameHint: status.adminUsername,
      supabaseConfigured,
    });
  });

  app.post('/api/auth/admin/claim', (req, res) => {
    try {
      const { username, password, fullName } = req.body ?? {};
      const admin = claimInitialAdmin({
        username: String(username || ''),
        password: String(password || ''),
        fullName: fullName ? String(fullName) : undefined,
      });
      const token = signAuthToken({
        sub: admin.id,
        username: admin.username,
        fullName: admin.fullName,
        role: 'admin',
      });
      res.status(201).json({
        token,
        user: {
          id: admin.id,
          username: admin.username,
          fullName: admin.fullName,
          role: 'admin',
        },
      });
    } catch (err: any) {
      const msg = String(err?.message || 'Unable to initialize admin account.');
      if (msg.startsWith('CONFLICT:')) {
        res.status(409).json({ error: msg.slice('CONFLICT:'.length) });
        return;
      }
      if (msg.startsWith('VALIDATION:')) {
        res.status(400).json({ error: msg.slice('VALIDATION:'.length) });
        return;
      }
      res.status(500).json({ error: 'Unable to initialize admin account.' });
    }
  });

  app.post('/api/auth/admin/login', (req, res) => {
    const { username, password } = req.body ?? {};
    if (!username || !password) {
      res.status(400).json({ error: 'Admin username and password are required.' });
      return;
    }
    const status = getAdminBootstrapStatus();
    if (!status.adminClaimed) {
      res.status(409).json({ error: 'Admin account has not been initialized yet.' });
      return;
    }
    const admin = authenticateAdmin(String(username), String(password));
    if (!admin) {
      res.status(401).json({ error: 'Invalid admin username or password.' });
      return;
    }
    const token = signAuthToken({
      sub: admin.id,
      username: admin.username,
      fullName: admin.fullName,
      role: 'admin',
    });
    res.json({
      token,
      user: {
        id: admin.id,
        username: admin.username,
        fullName: admin.fullName,
        role: 'admin',
      },
    });
  });

  app.post('/api/auth/staff/login', (req, res) => {
    const { username, password } = req.body ?? {};
    if (!username || !password) {
      res.status(400).json({ error: 'Staff username and password are required.' });
      return;
    }
    const result = authenticateStaff(String(username), String(password));
    if (result.disabled) {
      res.status(403).json({ error: 'This staff account has been disabled by the administrator.' });
      return;
    }
    if (!result.staff) {
      res.status(401).json({ error: 'Invalid staff username or password.' });
      return;
    }
    const token = signAuthToken({
      sub: result.staff.id,
      username: result.staff.username,
      fullName: result.staff.fullName,
      stationName: result.staff.stationName,
      role: 'staff',
    });
    res.json({
      token,
      user: {
        id: result.staff.id,
        username: result.staff.username,
        fullName: result.staff.fullName,
        stationName: result.staff.stationName,
        role: 'staff',
      },
    });
  });

  app.post('/api/auth/commuter/signup', (req, res) => {
    try {
      const { email, password, fullName } = req.body ?? {};
      const user = registerCommuterUser({
        email: String(email || ''),
        password: String(password || ''),
        fullName: String(fullName || ''),
      });
      const token = signAuthToken({
        sub: user.id,
        username: user.email,
        fullName: user.fullName,
        role: 'commuter',
      });
      res.status(201).json({
        token,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: 'commuter',
        },
      });
    } catch (err: any) {
      const msg = String(err?.message || 'Unable to create commuter account.');
      if (msg.startsWith('CONFLICT:')) {
        res.status(409).json({ error: msg.slice('CONFLICT:'.length) });
        return;
      }
      if (msg.startsWith('VALIDATION:')) {
        res.status(400).json({ error: msg.slice('VALIDATION:'.length) });
        return;
      }
      res.status(500).json({ error: 'Unable to create commuter account.' });
    }
  });

  app.post('/api/auth/commuter/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const user = authenticateCommuterUser(String(email), String(password));
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const token = signAuthToken({
      sub: user.id,
      username: user.email,
      fullName: user.fullName,
      role: 'commuter',
    });
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: 'commuter',
      },
    });
  });

  // Unified Sign-In (Email or Staff/Admin Username -> Commuter, Staff, or Admin)
  app.post('/api/auth/login', (req, res) => {
    const rawIdentifier = req.body?.identifier ?? req.body?.email ?? req.body?.username;
    const password = String(req.body?.password ?? '');
    const identifier = String(rawIdentifier ?? '').trim();

    if (!identifier || !password) {
      res.status(400).json({ error: 'Email or username and password are required.' });
      return;
    }

    // 1. Check Single Admin credentials
    const admin = authenticateAdmin(identifier, password);
    if (admin) {
      const token = signAuthToken({
        sub: admin.id,
        username: admin.username,
        fullName: admin.fullName,
        role: 'admin',
      });
      res.json({
        token,
        user: {
          id: admin.id,
          username: admin.username,
          fullName: admin.fullName,
          role: 'admin',
        },
      });
      return;
    }

    // 2. Check Station Staff credentials
    const staffResult = authenticateStaff(identifier, password);
    if (staffResult.disabled) {
      res.status(403).json({
        error: 'This staff account has been disabled by the administrator.',
      });
      return;
    }
    if (staffResult.staff) {
      const token = signAuthToken({
        sub: staffResult.staff.id,
        username: staffResult.staff.username,
        fullName: staffResult.staff.fullName,
        stationName: staffResult.staff.stationName,
        role: 'staff',
      });
      res.json({
        token,
        user: {
          id: staffResult.staff.id,
          username: staffResult.staff.username,
          fullName: staffResult.staff.fullName,
          stationName: staffResult.staff.stationName,
          role: 'staff',
        },
      });
      return;
    }

    // 3. Check Commuter email credentials
    if (identifier.includes('@')) {
      const commuter = authenticateCommuterUser(identifier, password);
      if (commuter) {
        const token = signAuthToken({
          sub: commuter.id,
          username: commuter.email,
          fullName: commuter.fullName,
          role: 'commuter',
        });
        res.json({
          token,
          user: {
            id: commuter.id,
            email: commuter.email,
            fullName: commuter.fullName,
            role: 'commuter',
          },
        });
        return;
      }
    }

    res.status(401).json({ error: 'Invalid email/username or password.' });
  });

  app.get('/api/auth/me', (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }
    const claims = verifyAuthToken(token);
    if (!claims) {
      res.status(401).json({ error: 'Session expired or invalid.' });
      return;
    }
    res.json({
      user: {
        id: claims.sub,
        username: claims.username,
        fullName: claims.fullName,
        role: claims.role,
        stationName: claims.stationName,
      },
    });
  });

  // Admin Portal: Dynamic Staff Account Management (Single-Admin Only)
  app.get('/api/admin/staff', requireRole(['admin']), (_req, res) => {
    res.json({ staff: listStaffUsersPublic() });
  });

  app.post('/api/admin/staff', requireRole(['admin']), (req, res) => {
    try {
      const { username, password, fullName, stationName } = req.body ?? {};
      const staff = createStaffUser({
        username: String(username || ''),
        password: String(password || ''),
        fullName: String(fullName || ''),
        stationName: String(stationName || ''),
      });
      res.status(201).json({ staff });
    } catch (err: any) {
      const msg = String(err?.message || 'Unable to create staff account.');
      if (msg.startsWith('CONFLICT:')) {
        res.status(409).json({ error: msg.slice('CONFLICT:'.length) });
        return;
      }
      if (msg.startsWith('VALIDATION:')) {
        res.status(400).json({ error: msg.slice('VALIDATION:'.length) });
        return;
      }
      res.status(500).json({ error: 'Unable to create staff account.' });
    }
  });

  app.patch('/api/admin/staff/:id', requireRole(['admin']), (req, res) => {
    try {
      const id = String(req.params.id || '');
      const { active, stationName, fullName, password } = req.body ?? {};
      const updated = updateStaffUser(id, {
        active: typeof active === 'boolean' ? active : undefined,
        stationName: typeof stationName === 'string' ? stationName : undefined,
        fullName: typeof fullName === 'string' ? fullName : undefined,
        password: typeof password === 'string' ? password : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Staff account not found.' });
        return;
      }
      res.json({ staff: updated });
    } catch (err: any) {
      const msg = String(err?.message || 'Unable to update staff account.');
      if (msg.startsWith('VALIDATION:')) {
        res.status(400).json({ error: msg.slice('VALIDATION:'.length) });
        return;
      }
      res.status(500).json({ error: 'Unable to update staff account.' });
    }
  });

  app.delete('/api/admin/staff/:id', requireRole(['admin']), (req, res) => {
    const id = String(req.params.id || '');
    const removed = deleteStaffUser(id);
    if (!removed) {
      res.status(404).json({ error: 'Staff account not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // 1. One-Shot Command Parser (Audio or Text -> Deterministic Action JSON)
  app.post('/api/command', async (req, res) => {
    try {
      const { audioBase64, mimeType, text, originStationId, userLat, userLng } = req.body ?? {};

      if (audioBase64 && typeof audioBase64 !== 'string') {
        res.status(400).json({ error: 'Invalid audio payload.' });
        return;
      }
      if (text && typeof text !== 'string') {
        res.status(400).json({ error: 'Invalid text command.' });
        return;
      }

      const intent = await parseOneShotCommand({ audioBase64, mimeType, text });

      if (intent.action_type === 'TRIP_PLAN') {
        let originStation = undefined;
        let originLandmark: ReturnType<typeof toOriginPointFromGeo> = null;
        let usedDefaultFallback = false;
        let quotaExceeded = false;

        // 1. Resolve origin: explicit spoken origin > live GPS > selected originStationId > Vanaz
        if (intent.origin_station && intent.origin_station !== 'CURRENT_LOCATION') {
          const originRes = await resolvePuneLocation(intent.origin_station);
          if (originRes.quotaExceeded) quotaExceeded = true;
          if (originRes.status === 'AMBIGUOUS') {
            res.json({
              action_type: 'DISAMBIGUATE_PLACE',
              transcript: intent.transcript,
              language_detected: intent.language_detected,
              field: 'origin',
              query: originRes.query,
              prompt: `Multiple Pune locations match "${originRes.query}". Pick your starting point:`,
              candidates: originRes.candidates,
              webSources: originRes.webSources,
              passenger_count: intent.passenger_count,
              pendingDestinationText: intent.destination_landmark || 'Ramwadi',
              quotaExceeded,
            });
            return;
          }
          if (originRes.status === 'RESOLVED') {
            originStation = originRes.match.nearestStation;
            originLandmark = toOriginPointFromGeo(originRes.match);
          }
        }

        if (!originStation && typeof userLat === 'number' && typeof userLng === 'number') {
          const gps = buildOriginFromGps(userLat, userLng);
          originStation = gps.station;
          originLandmark = gps.originLandmark;
        }

        if (!originStation && originStationId) {
          originStation = getStationByNameOrId(String(originStationId));
          usedDefaultFallback = originStation?.id === 'vanaz' && !(typeof userLat === 'number');
        }
        if (!originStation) {
          originStation = PUNE_METRO_STATIONS.find((s) => s.id === 'vanaz')!;
          usedDefaultFallback = !(typeof userLat === 'number');
        }

        // 2. Resolve destination
        const landmarkText = intent.destination_landmark || 'Shaniwar Peth';
        const destRes = await resolvePuneLocation(landmarkText);
        if (destRes.quotaExceeded) quotaExceeded = true;

        if (destRes.status === 'AMBIGUOUS') {
          res.json({
            action_type: 'DISAMBIGUATE_PLACE',
            transcript: intent.transcript,
            language_detected: intent.language_detected,
            field: 'destination',
            query: destRes.query,
            prompt: `Which "${destRes.query}" do you want to visit?`,
            candidates: destRes.candidates,
            webSources: destRes.webSources,
            passenger_count: intent.passenger_count,
            resolvedOrigin: {
              station: originStation,
              originLandmark,
              usedDefaultFallback,
            },
            quotaExceeded,
          });
          return;
        }

        if (destRes.status === 'NOT_FOUND') {
          res.json({
            action_type: 'UNKNOWN',
            transcript: intent.transcript,
            language_detected: intent.language_detected,
            hint: `Could not locate "${landmarkText}" in Pune. Try a metro station or well-known Pune area.`,
          });
          return;
        }

        const geo = destRes.match;
        const route = computeMetroRoute(originStation.id, geo.nearestStation.id, {
          lat: geo.lat,
          lng: geo.lng,
        });

        res.json({
          action_type: 'TRIP_PLAN',
          transcript: intent.transcript,
          language_detected: intent.language_detected,
          passenger_count: intent.passenger_count,
          originLandmark,
          landmark: toDestPointFromGeo(geo),
          route,
          usedDefaultFallback,
          webSources: geo.webSources,
          quotaExceeded,
        });
        return;
      }

      if (intent.action_type === 'LOST_SEARCH') {
        const query = intent.lost_item_query || intent.transcript || '';
        const items = await listPublicFoundItems(query);
        res.json({
          action_type: 'LOST_SEARCH',
          transcript: intent.transcript,
          language_detected: intent.language_detected,
          query,
          items,
          match: items[0] ?? null,
        });
        return;
      }

      res.json({
        action_type: 'UNKNOWN',
        transcript: intent.transcript,
        language_detected: intent.language_detected,
      });
    } catch (err: any) {
      const rawMsg = String(err?.message || '').toUpperCase();
      const isQuota =
        Number(err?.status ?? err?.code ?? 0) === 429 ||
        rawMsg.includes('429') ||
        rawMsg.includes('RESOURCE_EXHAUSTED');
      res.status(isQuota ? 503 : 500).json({
        error: isQuota
          ? 'Voice service is temporarily busy. Please try again in a few seconds or select a destination below.'
          : 'Unable to process voice command right now. Please type your destination below.',
      });
    }
  });

  // 2. Preset Landmark / Manual / Disambiguated Place Route Calculation
  app.post('/api/route-preview', async (req, res) => {
    try {
      const {
        originStationId,
        originPlace,
        destinationLandmark,
        destinationStationId,
        destinationPlace,
        passengerCount,
        userLat,
        userLng,
      } = req.body ?? {};
      const count = Math.min(6, Math.max(1, Number(passengerCount) || 1));

      let origin = originStationId ? getStationByNameOrId(String(originStationId)) : undefined;
      let originLandmark: ReturnType<typeof toOriginPointFromGeo> = null;
      let usedDefaultFallback = false;

      if (originPlace && typeof originPlace.lat === 'number' && typeof originPlace.lng === 'number') {
        const nearest = findNearestStation(originPlace.lat, originPlace.lng);
        origin = nearest.station;
        const distKm = Number(nearest.distanceKm.toFixed(2));
        if (distKm > 0.03) {
          originLandmark = {
            name: String(originPlace.name || 'Pickup Point'),
            formattedAddress: String(originPlace.formattedAddress || 'Pune, Maharashtra'),
            lat: originPlace.lat,
            lng: originPlace.lng,
            accessMode: distKm > 1.2 ? 'DRIVING' : 'WALKING',
            walkMinutes:
              distKm > 1.2
                ? Math.max(4, Math.round(distKm * 2.8 + 2))
                : Math.max(2, Math.round(distKm * 12)),
            distanceKm: distKm,
          };
        }
      } else if (typeof userLat === 'number' && typeof userLng === 'number') {
        const gps = buildOriginFromGps(userLat, userLng);
        if (!origin || origin.id === gps.station.id) {
          origin = gps.station;
          originLandmark = gps.originLandmark;
        }
      }

      if (!origin) {
        origin = PUNE_METRO_STATIONS.find((s) => s.id === 'vanaz')!;
        usedDefaultFallback = !(typeof userLat === 'number');
      }

      let destStation = destinationStationId
        ? getStationByNameOrId(String(destinationStationId))
        : undefined;
      let landmark: ReturnType<typeof toDestPointFromGeo> = null;
      let quotaExceeded = false;
      let webSources: Array<{ title: string; uri: string }> | undefined;

      if (
        !destStation &&
        destinationPlace &&
        typeof destinationPlace.lat === 'number' &&
        typeof destinationPlace.lng === 'number'
      ) {
        const nearest = findNearestStation(destinationPlace.lat, destinationPlace.lng);
        destStation = nearest.station;
        const distKm = Number(nearest.distanceKm.toFixed(2));
        if (distKm > 0.03) {
          landmark = {
            name: String(destinationPlace.name || 'Destination'),
            formattedAddress: String(destinationPlace.formattedAddress || 'Pune, Maharashtra'),
            lat: destinationPlace.lat,
            lng: destinationPlace.lng,
            accessMode: distKm > 1.2 ? 'DRIVING' : 'WALKING',
            walkMinutes:
              distKm > 1.2
                ? Math.max(4, Math.round(distKm * 2.8 + 2))
                : Math.max(2, Math.round(distKm * 12)),
            distanceKm: distKm,
          };
        }
      } else if (!destStation && destinationLandmark) {
        const destRes = await resolvePuneLocation(String(destinationLandmark));
        if (destRes.quotaExceeded) quotaExceeded = true;
        if (destRes.status === 'AMBIGUOUS') {
          res.json({
            action_type: 'DISAMBIGUATE_PLACE',
            field: 'destination',
            query: destRes.query,
            prompt: `Which "${destRes.query}" do you want to visit?`,
            candidates: destRes.candidates,
            webSources: destRes.webSources,
            passenger_count: count,
            resolvedOrigin: {
              station: origin,
              originLandmark,
              usedDefaultFallback,
            },
            quotaExceeded,
          });
          return;
        }
        if (destRes.status === 'RESOLVED') {
          destStation = destRes.match.nearestStation;
          landmark = toDestPointFromGeo(destRes.match);
          webSources = destRes.match.webSources;
        }
      }

      const destination = destStation ?? PUNE_METRO_STATIONS.find((s) => s.id === 'pmc-bhavan')!;
      const route = computeMetroRoute(
        origin.id,
        destination.id,
        landmark ? { lat: landmark.lat, lng: landmark.lng } : undefined
      );

      res.json({
        action_type: 'TRIP_PLAN',
        passenger_count: count,
        originLandmark,
        landmark,
        route,
        usedDefaultFallback,
        webSources,
        quotaExceeded,
      });
    } catch {
      res.status(500).json({ error: 'Unable to find that route right now. Please try another Pune location.' });
    }
  });

  // 2b. Cached Street Routing Proxy (Prevents browser OSRM 429 errors on Vercel/production)
  app.get('/api/street-route', async (req, res) => {
    const fromLat = Number(req.query.fromLat);
    const fromLng = Number(req.query.fromLng);
    const toLat = Number(req.query.toLat);
    const toLng = Number(req.query.toLng);
    const mode = req.query.mode === 'DRIVING' ? 'DRIVING' : 'WALKING';
    const destLabel = String(req.query.destLabel || 'Metro Station').trim() || 'Metro Station';

    if (
      !Number.isFinite(fromLat) ||
      !Number.isFinite(fromLng) ||
      !Number.isFinite(toLat) ||
      !Number.isFinite(toLng)
    ) {
      res.status(400).json({ error: 'Valid coordinates are required.' });
      return;
    }

    const cacheKey = `${mode}:${fromLat.toFixed(4)},${fromLng.toFixed(4)}->${toLat.toFixed(4)},${toLng.toFixed(4)}`;
    const cached = STREET_ROUTE_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.data);
      return;
    }

    const fallbackKm = Number(haversineKm(fromLat, fromLng, toLat, toLng).toFixed(2));
    const fallbackMinutes = Math.max(
      1,
      Math.round(mode === 'WALKING' ? fallbackKm * 12 : fallbackKm * 3 + 2)
    );
    const fallbackPayload: CachedStreetRoute['data'] = {
      source: 'fallback',
      coords: [
        [fromLat, fromLng],
        [toLat, toLng],
      ],
      distanceKm: fallbackKm,
      minutes: fallbackMinutes,
      steps: [
        {
          instruction: `Head toward ${destLabel}`,
          distanceMeters: Math.round(fallbackKm * 1000),
          durationMinutes: fallbackMinutes,
          maneuverType: 'depart',
        },
      ],
    };

    if (Date.now() < osrmCooldownUntil) {
      res.json(fallbackPayload);
      return;
    }

    try {
      const profile = mode === 'WALKING' ? 'foot' : 'driving';
      const url = `https://router.project-osrm.org/route/v1/${profile}/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson&steps=true`;
      const upstream = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'MetroSaathi-Pune/1.0',
        },
        signal: AbortSignal.timeout(4000),
      });

      if (upstream.status === 429) {
        osrmCooldownUntil = Date.now() + 60 * 1000;
        res.json(fallbackPayload);
        return;
      }

      if (!upstream.ok) {
        res.json(fallbackPayload);
        return;
      }

      const rawText = (await upstream.text()).trim();
      if (!rawText.startsWith('{')) {
        res.json(fallbackPayload);
        return;
      }

      const data = JSON.parse(rawText) as {
        routes?: Array<{
          distance?: number;
          duration?: number;
          geometry?: { coordinates?: Array<[number, number]> };
          legs?: Array<{
            steps?: Array<{
              distance?: number;
              duration?: number;
              name?: string;
              maneuver?: { type?: string; modifier?: string };
            }>;
          }>;
        }>;
      };

      const r = data?.routes?.[0];
      const rawCoords = r?.geometry?.coordinates;
      if (!rawCoords || rawCoords.length < 2) {
        res.json(fallbackPayload);
        return;
      }

      const rawSteps = r?.legs?.[0]?.steps || [];
      const steps = rawSteps.map((s) => {
        const distMeters = Math.max(0, Math.round(s.distance ?? 0));
        const durMins = Math.max(
          1,
          Math.round(mode === 'WALKING' ? (distMeters / 1000) * 12 : (s.duration ?? 60) / 60)
        );
        return {
          instruction: formatOsrmStepText(s, destLabel),
          distanceMeters: distMeters,
          durationMinutes: durMins,
          maneuverType: s.maneuver?.type || 'continue',
          modifier: s.maneuver?.modifier,
          roadName: s.name?.trim() || undefined,
        };
      });

      const primaryRoad = steps.find((s) => s.roadName && s.roadName.length > 1)?.roadName;
      const distanceKm = Number(((r?.distance ?? 0) / 1000 || fallbackKm).toFixed(2));
      const minutes = Math.max(
        1,
        Math.round(mode === 'WALKING' ? ((r?.distance ?? 0) / 1000) * 12 : (r?.duration ?? 240) / 60)
      );

      const result: CachedStreetRoute['data'] = {
        source: 'osrm',
        coords: rawCoords.map(([lng, lat]) => [lat, lng]),
        distanceKm,
        minutes,
        viaRoad: primaryRoad,
        steps: steps.length > 0 ? steps : fallbackPayload.steps,
      };

      if (STREET_ROUTE_CACHE.size > 500) {
        const oldestKey = STREET_ROUTE_CACHE.keys().next().value;
        if (oldestKey) STREET_ROUTE_CACHE.delete(oldestKey);
      }
      STREET_ROUTE_CACHE.set(cacheKey, { expiresAt: Date.now() + STREET_CACHE_TTL_MS, data: result });
      res.json(result);
    } catch {
      res.json(fallbackPayload);
    }
  });

  // 3. Tickets CRUD
  app.post('/api/tickets', async (req, res) => {
    try {
      const {
        user_id,
        source_station,
        destination_station,
        destination_landmark,
        interchange_station,
        passenger_count,
        total_fare,
      } = req.body ?? {};

      if (!source_station || !destination_station) {
        res.status(400).json({ error: 'Origin and destination stations are required.' });
        return;
      }

      const count = Math.min(6, Math.max(1, Number(passenger_count) || 1));
      const fare = Math.max(10, Number(total_fare) || 20);
      const qr_token = `MFP-${Date.now().toString(36).toUpperCase()}-${Math.random()
        .toString(36)
        .slice(2, 7)
        .toUpperCase()}`;

      const ticket = await createTicketRecord({
        user_id: String(user_id || 'demo-commuter-01'),
        source_station: String(source_station),
        destination_station: String(destination_station),
        destination_landmark: destination_landmark ? String(destination_landmark) : null,
        interchange_station: interchange_station ? String(interchange_station) : null,
        passenger_count: count,
        total_fare: fare,
        qr_token,
        status: 'ACTIVE',
      });

      res.status(201).json({ ticket });
    } catch {
      res.status(500).json({ error: 'Failed to issue ticket.' });
    }
  });

  app.get('/api/tickets', async (req, res) => {
    try {
      const userId = String(req.query.userId || 'demo-commuter-01');
      const tickets = await listTicketsForUser(userId);
      res.json({ tickets });
    } catch {
      res.status(500).json({ error: 'Failed to fetch tickets.' });
    }
  });

  // 4. Lost & Found Commuter Endpoints (Station-location only; photo & secret stay with Staff)
  app.get('/api/lost-found/items', async (req, res) => {
    try {
      const query = String(req.query.q || '').trim();
      const items = await listPublicFoundItems(query);
      res.json({ query, items });
    } catch {
      res.status(500).json({ error: 'Unable to load found items.' });
    }
  });

  app.post('/api/lost-found/search', async (req, res) => {
    try {
      const query = String(req.body?.query || '').trim();
      const items = await listPublicFoundItems(query);
      res.json({
        query,
        items,
        match: items[0] ?? null,
      });
    } catch {
      res.status(500).json({ error: 'Unable to search found items right now.' });
    }
  });

  app.post('/api/lost-found/claim-request', async (req, res) => {
    try {
      const { itemId, claimantName, claimantPhone, submittedDetail } = req.body ?? {};
      if (!itemId) {
        res.status(400).json({ error: 'Item ID is required.' });
        return;
      }
      const result = await createLostClaimRequest({
        itemId: String(itemId),
        claimantName: String(claimantName || ''),
        claimantPhone: String(claimantPhone || ''),
        submittedDetail: String(submittedDetail || ''),
      });
      res.status(201).json(result);
    } catch (err: any) {
      const msg = String(err?.message || 'Could not submit online claim.');
      if (msg.startsWith('NOT_FOUND:')) {
        res.status(404).json({ error: msg.slice('NOT_FOUND:'.length) });
        return;
      }
      if (msg.startsWith('CONFLICT:')) {
        res.status(409).json({ error: msg.slice('CONFLICT:'.length) });
        return;
      }
      if (msg.startsWith('VALIDATION:')) {
        res.status(400).json({ error: msg.slice('VALIDATION:'.length) });
        return;
      }
      res.status(500).json({ error: 'Could not submit online claim.' });
    }
  });

  app.post('/api/lost-found/verify', async (req, res) => {
    try {
      const { itemId, answer, sessionKey } = req.body ?? {};
      if (!itemId || !answer) {
        res.status(400).json({ error: 'Item ID and verification answer are required.' });
        return;
      }

      const item = await getFoundItemById(String(itemId));
      if (!item) {
        res.status(404).json({ error: 'Item record not found.' });
        return;
      }

      const trackerKey = `${String(sessionKey || 'anon')}:${item.id}`;
      const usedAttempts = attemptTracker[trackerKey] || 0;
      if (usedAttempts >= 2) {
        res.json({
          verified: false,
          attemptsRemaining: 0,
          lockedOut: true,
          stationName: item.station_name,
          message: `Verification limit reached. Visit ${item.station_name} Helpdesk with ID.`,
        });
        return;
      }

      const check = await verifyOwnershipAnswerWithAI({
        question: item.verification_question,
        secretDetail: item.secret_verification_detail,
        userAnswer: String(answer),
      });

      if (check.verified) {
        await updateFoundItemStatus(item.id, 'VERIFIED');
        delete attemptTracker[trackerKey];
        const revealed = sanitizeFoundItemForCommuter({ ...item, status: 'VERIFIED' }, 0);
        res.json({
          verified: true,
          attemptsRemaining: 2,
          lockedOut: false,
          item: revealed,
          message: `Pre-verified! Please visit ${item.counter_location} with ID for physical handover.`,
        });
        return;
      }

      const nextAttempts = usedAttempts + 1;
      attemptTracker[trackerKey] = nextAttempts;
      const attemptsRemaining = Math.max(0, 2 - nextAttempts);

      res.json({
        verified: false,
        attemptsRemaining,
        lockedOut: attemptsRemaining === 0,
        stationName: item.station_name,
        message:
          attemptsRemaining === 0
            ? `Verification limit reached. Visit ${item.station_name} Helpdesk with ID.`
            : 'That detail did not match our station record. 1 attempt remaining.',
      });
    } catch {
      res.status(500).json({ error: 'Verification failed. Please try again.' });
    }
  });

  app.post('/api/lost-found/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType } = req.body ?? {};
      if (!audioBase64 || !mimeType) {
        res.status(400).json({ error: 'Audio payload is required.' });
        return;
      }
      const parsed = await parseOneShotCommand({
        audioBase64: String(audioBase64),
        mimeType: String(mimeType),
      });
      res.json({ transcript: parsed.transcript });
    } catch {
      res.status(500).json({ error: 'Could not transcribe answer.' });
    }
  });

  app.post('/api/lost-found/alerts', async (req, res) => {
    try {
      const { query, contactHint } = req.body ?? {};
      if (!query) {
        res.status(400).json({ error: 'Query is required.' });
        return;
      }
      const alert = await saveLostAlert(String(query), String(contactHint || 'Commuter Session'));
      res.status(201).json({ alert });
    } catch {
      res.status(500).json({ error: 'Failed to save alert.' });
    }
  });

  // 5. Station Staff 1-Snap Logger & OTP Claim Desk (Protected by Verified Staff/Admin Bearer Session)
  app.post('/api/staff-ingest', requireRole(['staff', 'admin']), async (req, res) => {
    try {
      const { imageBase64, mimeType, stationName } = req.body ?? {};
      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Item photograph is required.' });
        return;
      }

      const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
      const cleanMime = allowedMimes.includes(String(mimeType)) ? String(mimeType) : 'image/jpeg';

      const extracted = await extractFoundItemFromPhoto({
        imageBase64,
        mimeType: cleanMime,
        stationName: String(stationName || 'Civil Court'),
      });

      res.json({ extracted });
    } catch {
      res.status(500).json({ error: 'Unable to analyze item photograph right now.' });
    }
  });

  app.get('/api/staff/items', requireRole(['staff', 'admin']), async (_req, res) => {
    try {
      const items = await listAllFoundItemsStaff();
      res.json({ items });
    } catch {
      res.status(500).json({ error: 'Failed to load station inventory.' });
    }
  });

  app.post('/api/staff/items', requireRole(['staff', 'admin']), async (req: AuthenticatedRequest, res) => {
    try {
      const {
        image_url,
        station_name,
        category,
        primary_color,
        public_summary,
        secret_verification_detail,
        verification_question,
        search_tags,
      } = req.body ?? {};

      if (!image_url || !station_name || !category || !secret_verification_detail) {
        res.status(400).json({ error: 'Missing required item fields.' });
        return;
      }

      const created = await createFoundItemRecord({
        staff_id: req.auth?.sub || 'staff-authenticated',
        image_url: String(image_url),
        station_name: String(station_name),
        category: String(category),
        primary_color: String(primary_color || 'Unknown'),
        public_summary: String(public_summary || `${category} found at ${station_name}`),
        secret_verification_detail: String(secret_verification_detail),
        verification_question: verification_question ? String(verification_question) : '',
        search_tags: Array.isArray(search_tags) ? search_tags.map(String) : [String(category).toLowerCase()],
      });

      res.status(201).json({ item: created });
    } catch {
      res.status(500).json({ error: 'Failed to save item to station log.' });
    }
  });

  app.post('/api/staff/claim', requireRole(['staff', 'admin']), async (req, res) => {
    try {
      const { itemId, otp, directPhysicalCheck } = req.body ?? {};
      if (!itemId) {
        res.status(400).json({ error: 'Item ID is required.' });
        return;
      }
      const item = await getFoundItemById(String(itemId));
      if (!item) {
        res.status(404).json({ error: 'Item not found.' });
        return;
      }
      if (!directPhysicalCheck) {
        if (!otp || item.claim_otp !== String(otp).trim()) {
          res.status(400).json({ error: 'Invalid 4-digit Claim OTP. Please recheck passenger pass.' });
          return;
        }
      }
      await updateFoundItemStatus(item.id, 'CLAIMED');
      const items = await listAllFoundItemsStaff();
      const updated = items.find((i) => i.id === item.id) ?? null;
      res.json({ item: updated });
    } catch {
      res.status(500).json({ error: 'Failed to mark item claimed.' });
    }
  });

  app.post('/api/staff/claim-review', requireRole(['staff', 'admin']), async (req, res) => {
    try {
      const { claimId, decision, staffNote } = req.body ?? {};
      if (!claimId || (decision !== 'APPROVED' && decision !== 'REJECTED')) {
        res.status(400).json({ error: 'Claim ID and valid decision (APPROVED or REJECTED) are required.' });
        return;
      }
      const result = await reviewLostClaimRequest({
        claimId: String(claimId),
        decision,
        staffNote: staffNote ? String(staffNote) : undefined,
      });
      res.json(result);
    } catch (err: any) {
      const msg = String(err?.message || 'Failed to review claim.');
      if (msg.startsWith('NOT_FOUND:')) {
        res.status(404).json({ error: msg.slice('NOT_FOUND:'.length) });
        return;
      }
      res.status(500).json({ error: 'Failed to review claim.' });
    }
  });

  // Ensure unmatched /api/* routes always return JSON (never fall through to HTML SPA fallback)
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Service endpoint unavailable.' });
  });

  // Global Express JSON error boundary for API routes (e.g. malformed request JSON or payload limit)
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (req.path.startsWith('/api')) {
      const status = typeof err?.status === 'number' && err.status >= 400 ? err.status : 400;
      res.status(status).json({ error: 'Unable to process request right now.' });
      return;
    }
    next(err);
  });

  return app;
}

export const apiApp = createApiApp();

async function startServer() {
  const app = apiApp;

  // Vite Dev Middleware or Static Production Build (standalone Node server only)
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Metro Saathi server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
  startServer();
}

export default apiApp;
