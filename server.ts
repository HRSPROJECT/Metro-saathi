import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  PUNE_METRO_STATIONS,
  computeMetroRoute,
  findNearestStation,
  getStationByNameOrId,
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
  createFoundItemRecord,
  createTicketRecord,
  getFoundItemById,
  listAllFoundItemsStaff,
  listTicketsForUser,
  listUnclaimedFoundItems,
  sanitizeFoundItemForCommuter,
  saveLostAlert,
  scoreItemMatch,
  updateFoundItemStatus,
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'MetroFlow Pune API' });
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
        const items = await listUnclaimedFoundItems();
        const scored = items
          .map((item) => ({ item, score: scoreItemMatch(query, item) }))
          .filter((entry) => entry.score > 0)
          .sort((a, b) => b.score - a.score);

        const best = scored[0]?.item ?? null;
        res.json({
          action_type: 'LOST_SEARCH',
          transcript: intent.transcript,
          language_detected: intent.language_detected,
          query,
          match: best ? sanitizeFoundItemForCommuter(best, best.status === 'VERIFIED') : null,
        });
        return;
      }

      res.json({
        action_type: 'UNKNOWN',
        transcript: intent.transcript,
        language_detected: intent.language_detected,
      });
    } catch (err: any) {
      const msg = err?.message || 'Unable to process command.';
      const status = msg.includes('GEMINI_API_KEY') ? 503 : 500;
      res.status(status).json({ error: msg });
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
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to compute metro route.' });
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
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to issue ticket.' });
    }
  });

  app.get('/api/tickets', async (req, res) => {
    try {
      const userId = String(req.query.userId || 'demo-commuter-01');
      const tickets = await listTicketsForUser(userId);
      res.json({ tickets });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to fetch tickets.' });
    }
  });

  // 4. Lost & Found Deterministic Commuter Endpoints
  app.post('/api/lost-found/search', async (req, res) => {
    try {
      const query = String(req.body?.query || '').trim();
      if (!query) {
        res.status(400).json({ error: 'Please describe the lost item.' });
        return;
      }
      const items = await listUnclaimedFoundItems();
      const scored = items
        .map((item) => ({ item, score: scoreItemMatch(query, item) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);

      const best = scored[0]?.item ?? null;
      res.json({
        query,
        match: best ? sanitizeFoundItemForCommuter(best, best.status === 'VERIFIED') : null,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Search failed.' });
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
        const revealed = sanitizeFoundItemForCommuter({ ...item, status: 'VERIFIED' }, true);
        res.json({
          verified: true,
          attemptsRemaining: 2,
          lockedOut: false,
          item: revealed,
          message: 'Ownership verified! Present this 4-digit OTP at the station counter.',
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
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Verification failed.' });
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
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Could not transcribe answer.' });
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
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to save alert.' });
    }
  });

  // 5. Station Staff 1-Snap Logger & OTP Claim Desk
  app.post('/api/staff-ingest', async (req, res) => {
    try {
      const role = req.header('x-metro-role');
      if (role !== 'staff') {
        res.status(403).json({ error: 'Staff role required for station item ingestion.' });
        return;
      }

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
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to analyze item photo.' });
    }
  });

  app.get('/api/staff/items', async (req, res) => {
    try {
      const role = req.header('x-metro-role');
      if (role !== 'staff') {
        res.status(403).json({ error: 'Staff role required.' });
        return;
      }
      const items = await listAllFoundItemsStaff();
      res.json({ items });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load station inventory.' });
    }
  });

  app.post('/api/staff/items', async (req, res) => {
    try {
      const role = req.header('x-metro-role');
      if (role !== 'staff') {
        res.status(403).json({ error: 'Staff role required.' });
        return;
      }
      const {
        staff_id,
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
        staff_id: String(staff_id || 'staff-demo-01'),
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
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to save item to station log.' });
    }
  });

  app.post('/api/staff/claim', async (req, res) => {
    try {
      const role = req.header('x-metro-role');
      if (role !== 'staff') {
        res.status(403).json({ error: 'Staff role required.' });
        return;
      }
      const { itemId, otp } = req.body ?? {};
      if (!itemId || !otp) {
        res.status(400).json({ error: 'Item ID and 4-digit OTP are required.' });
        return;
      }
      const item = await getFoundItemById(String(itemId));
      if (!item) {
        res.status(404).json({ error: 'Item not found.' });
        return;
      }
      if (item.claim_otp !== String(otp).trim()) {
        res.status(400).json({ error: 'Invalid 4-digit Claim OTP. Please recheck passenger pass.' });
        return;
      }
      const updated = await updateFoundItemStatus(item.id, 'CLAIMED');
      res.json({ item: updated });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to mark item claimed.' });
    }
  });

  // Vite Dev Middleware or Static Production Build
  if (process.env.NODE_ENV !== 'production') {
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
    console.log(`MetroFlow Pune server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
