export type AppLang = 'en' | 'mr' | 'hi';

export interface TranslationBundle {
  nav: {
    brand: string;
    bookRoute: string;
    lostFound: string;
    staffPortal: string;
    adminPortal: string;
    signIn: string;
    signOut: string;
    staffShort: string;
    adminShort: string;
  };
  auth: {
    signInTitle: string;
    signInSub: string;
    createTitle: string;
    createSub: string;
    fullNamePlaceholder: string;
    identifierPlaceholder: string;
    passwordPlaceholder: string;
    newPasswordPlaceholder: string;
    signInBtn: string;
    createBtn: string;
    newCommuterPrompt: string;
    createLink: string;
    alreadyPrompt: string;
    signInLink: string;
    roleHint: string;
  };
  command: {
    tapHoldLabel: string;
    startingMic: string;
    listeningLabel: string;
    processingLabel: string;
    placeholder: string;
    run: string;
    helperBadge: string;
  };
  trip: {
    subtitle: string;
    title: string;
    helperText: string;
    step1Origin: string;
    gpsActive: string;
    detectGps: string;
    refreshGps: string;
    step2Dest: string;
    destPlaceholder: string;
    findRouteBtn: string;
    quickLandmarks: string;
    doorToDoor: string;
    stops: string;
    minMetro: string;
    changeRoute: string;
    boardStation: string;
    exitStation: string;
    passengers: string;
    passengerSingular: string;
    passengerPlural: string;
    estMetroFare: string;
    bookMetroTicket: string;
    useMyGps: string;
    gpsMissingBanner: string;
    cabTitle: string;
    cabSubtitle: string;
    firstMile: string;
    lastMile: string;
    directCab: string;
    bookUber: string;
    bookOla: string;
    cabCategories: Record<'bike' | 'auto' | 'compact' | 'economy_sedan' | 'economy_suv', string>;
    walkBox: {
      badgeNearest: string;
      walkTo: string;
      driveTo: string;
      needGpsTitle: string;
      needGpsSub: string;
      enableGpsWalk: string;
      startWalk: string;
      stopWalk: string;
      stepsBtn: string;
      hideStepsBtn: string;
      liveBanner: string;
      arrivedBanner: string;
      walkModeLabel: string;
      driveModeLabel: string;
      viaRoad: string;
      cabEstLabel: string;
    };
    bookingModal: {
      badge: string;
      title: string;
      startStation: string;
      endStation: string;
      changeAt: string;
      directLine: string;
      fare: string;
      chooseChannel: string;
      whatsappTitle: string;
      whatsappSub: string;
      appTitle: string;
      appSub: string;
      cancel: string;
    };
  };
  lost: {
    badge: string;
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    searchBtn: string;
    showAllBtn: string;
    privacyBanner: string;
    stationHeldAt: string;
    counterLabel: string;
    claimItemBtn: string;
    alreadyPending: string;
    noItems: string;
    reportAlertBtn: string;
    alertSavedBtn: string;
    claimFormTitle: string;
    claimFormSub: string;
    yourName: string;
    phoneLabel: string;
    detailLabel: string;
    detailPlaceholder: string;
    submitClaimBtn: string;
    cancelBtn: string;
    passTitle: string;
    passSub: string;
    refCodeLabel: string;
    visitStationTitle: string;
    visitStationBody: string;
    doneResetBtn: string;
  };
}

export const TRANSLATIONS: Record<AppLang, TranslationBundle> = {
  en: {
    nav: {
      brand: 'MetroFlow Pune',
      bookRoute: 'Book & Route',
      lostFound: 'Lost & Found',
      staffPortal: 'Staff Portal',
      adminPortal: 'Admin Portal',
      signIn: 'Sign In',
      signOut: 'Sign Out',
      staffShort: 'Staff',
      adminShort: 'Admin',
    },
    auth: {
      signInTitle: 'Sign In to MetroFlow',
      signInSub: 'One login for Commuters (email), Station Staff, or Admin (username)',
      createTitle: 'Create Commuter Account',
      createSub: 'Register with your email & password for Pune Metro',
      fullNamePlaceholder: 'Full name',
      identifierPlaceholder: 'Email or Staff / Admin username',
      passwordPlaceholder: 'Password',
      newPasswordPlaceholder: 'Password (min 6 characters)',
      signInBtn: 'Sign In',
      createBtn: 'Create Commuter Account',
      newCommuterPrompt: 'New commuter?',
      createLink: 'Create account',
      alreadyPrompt: 'Already registered?',
      signInLink: 'Sign in',
      roleHint: 'Staff & Admin accounts are routed directly to their portal upon sign in.',
    },
    command: {
      tapHoldLabel: 'Tap or Hold to Speak Command',
      startingMic: 'Starting Mic…',
      listeningLabel: 'Listening · Tap to Send',
      processingLabel: 'Locating & Routing…',
      placeholder: 'Type destination or lost item (e.g. "Phoenix Mall" or "Black wallet")',
      run: 'Go',
      helperBadge: 'Speak in Marathi, Hindi, or English',
    },
    trip: {
      subtitle: 'Pune Metro · Purple & Aqua Lines',
      title: 'Where do you want to go?',
      helperText:
        'Pick your starting point, enter any Pune place below, or hold the mic button to speak in Marathi, Hindi, or English.',
      step1Origin: '1. Starting Point / Nearest Metro',
      gpsActive: 'Nearest Station (GPS Active)',
      detectGps: 'Use My GPS',
      refreshGps: 'Refresh GPS',
      step2Dest: '2. Destination Place or Metro Station',
      destPlaceholder: 'e.g. Phoenix Mall, Shaniwar Wada, FC Road…',
      findRouteBtn: 'Find Route',
      quickLandmarks: 'Popular Pune Places',
      doorToDoor: 'Door-to-Door Transit',
      stops: 'Metro Stops',
      minMetro: 'min metro',
      changeRoute: 'Change Route',
      boardStation: 'Board Station',
      exitStation: 'Exit Station',
      passengers: 'Passengers',
      passengerSingular: 'Passenger',
      passengerPlural: 'Passengers',
      estMetroFare: 'Estimated Metro Fare',
      bookMetroTicket: 'Book Metro Ticket',
      useMyGps: 'Use My GPS',
      gpsMissingBanner:
        'GPS not shared yet — showing route from selected station. Share GPS to map from your exact doorstep.',
      cabTitle: 'Auto & Cab Options (Last-Mile & Feeder)',
      cabSubtitle: 'Compare Pune estimates and launch Uber or Ola with pickup & drop pre-filled',
      firstMile: 'Pickup → Board Station',
      lastMile: 'Exit Station → Destination',
      directCab: 'Direct Cab (Start → End)',
      bookUber: 'Open in Uber',
      bookOla: 'Open in Ola',
      cabCategories: {
        bike: 'Bike',
        auto: 'Auto',
        compact: 'Mini',
        economy_sedan: 'Sedan',
        economy_suv: 'SUV',
      },
      walkBox: {
        badgeNearest: 'Nearest Metro Access',
        walkTo: 'Walk to',
        driveTo: 'Ride to',
        needGpsTitle: 'Walk to Nearest Metro Station',
        needGpsSub: 'Share GPS to get live walking route & turn-by-turn directions to the station.',
        enableGpsWalk: 'Go to Station',
        startWalk: 'Start Walk',
        stopWalk: 'Stop',
        stepsBtn: 'Steps',
        hideStepsBtn: 'Hide Steps',
        liveBanner: 'Live Walking Guidance Active',
        arrivedBanner: 'You have arrived at the Metro station entrance!',
        walkModeLabel: 'Walk',
        driveModeLabel: 'Ride',
        viaRoad: 'via',
        cabEstLabel: 'Station Feeder Cabs (Auto / Uber / Ola)',
      },
      bookingModal: {
        badge: 'Official Pune Metro Ticketing',
        title: 'Book Your Metro Ticket',
        startStation: 'Starting Station',
        endStation: 'Ending Station',
        changeAt: 'Change at',
        directLine: 'Direct Line',
        fare: 'Fare',
        chooseChannel: 'Choose where to pay & receive your official metro ticket:',
        whatsappTitle: 'Book via WhatsApp',
        whatsappSub: 'Official Pune Metro (+91 94201 01990)',
        appTitle: 'Book via Pune Metro Official App',
        appSub: 'MahaMetro Mobile Ticketing',
        cancel: 'Cancel',
      },
    },
    lost: {
      badge: 'Pune Metro Lost & Found · Station Desk Verification',
      title: 'Find Which Metro Station Holds Your Item',
      subtitle:
        'Search or browse logged items to find the exact station counter. Photos & security details stay private with station staff until physical verification.',
      searchPlaceholder: 'Search item (e.g. blue bag, black wallet, bottle, earbuds)…',
      searchBtn: 'Search',
      showAllBtn: 'Show All',
      privacyBanner:
        'Privacy & Security: Only the item type and holding Metro station counter are shown online. Final check happens physically at the station desk.',
      stationHeldAt: 'Held at Metro Station',
      counterLabel: 'Counter',
      claimItemBtn: 'Submit Online Claim',
      alreadyPending: 'online claim(s) pending staff review',
      noItems: 'No matching unclaimed items found right now.',
      reportAlertBtn: 'Notify Station Desk',
      alertSavedBtn: 'Lost Alert Saved',
      claimFormTitle: 'Pre-Register Your Claim Online',
      claimFormSub:
        'Station staff will review your details and complete physical verification when you visit the counter.',
      yourName: 'Your Full Name',
      phoneLabel: 'Mobile Number',
      detailLabel: 'Identifying Detail (Only you know)',
      detailPlaceholder: 'e.g. Red bicycle keychain, sticker, brand or contents inside',
      submitClaimBtn: 'Get Claim Reference Code',
      cancelBtn: 'Back to Items',
      passTitle: 'Online Claim Submitted — Visit Station for Physical Verification',
      passSub: 'Carry valid Government Photo ID to the counter below. Station staff will physically verify and release your item.',
      refCodeLabel: 'Claim Reference Code',
      visitStationTitle: 'Go to This Metro Station Counter',
      visitStationBody: 'Show your Claim Reference Code and original ID card to the Station Officer on duty.',
      doneResetBtn: 'Back to Lost & Found',
    },
  },
  mr: {
    nav: {
      brand: 'मेट्रोफ्लो पुणे',
      bookRoute: 'तिकीट व मार्ग',
      lostFound: 'हरवलेले व सापडलेले',
      staffPortal: 'स्टाफ पोर्टल',
      adminPortal: 'अॅडमिन पोर्टल',
      signIn: 'साइन इन',
      signOut: 'बाहेर पडा',
      staffShort: 'स्टाफ',
      adminShort: 'अॅडमिन',
    },
    auth: {
      signInTitle: 'मेट्रोफ्लो मध्ये साइन इन करा',
      signInSub: 'प्रवासी (ईमेल), स्टेशन स्टाफ किंवा अॅडमिन (यूझरनेम) साठी एकच लॉगिन',
      createTitle: 'नवीन प्रवासी खाते तयार करा',
      createSub: 'पुणे मेट्रोसाठी ईमेल आणि पासवर्ड वापरून नोंदणी करा',
      fullNamePlaceholder: 'पूर्ण नाव',
      identifierPlaceholder: 'ईमेल किंवा स्टाफ / अॅडमिन यूझरनेम',
      passwordPlaceholder: 'पासवर्ड',
      newPasswordPlaceholder: 'पासवर्ड (किमान ६ अक्षरे)',
      signInBtn: 'साइन इन करा',
      createBtn: 'खाते तयार करा',
      newCommuterPrompt: 'नवीन प्रवासी आहात?',
      createLink: 'खाते तयार करा',
      alreadyPrompt: 'आधीच खाते आहे?',
      signInLink: 'साइन इन करा',
      roleHint: 'स्टाफ आणि अॅडमिन लॉगिन केल्यावर थेट त्यांच्या पोर्टलवर जातील.',
    },
    command: {
      tapHoldLabel: 'बोलण्यासाठी दाबा किंवा धरून ठेवा',
      startingMic: 'माइक सुरू होत आहे…',
      listeningLabel: 'ऐकत आहे · पाठवण्यासाठी टॅप करा',
      processingLabel: 'स्थान व मार्ग शोधत आहे…',
      placeholder: 'ठिकाण किंवा हरवलेली वस्तू टाइप करा (उदा. "शनिवार वाडा" किंवा "निळी बॅग")',
      run: 'शोधा',
      helperBadge: 'मराठी, हिंदी किंवा इंग्रजीमध्ये बोला',
    },
    trip: {
      subtitle: 'पुणे मेट्रो · पर्पल आणि अॅक्वा लाईन',
      title: 'तुम्हाला कुठे जायचे आहे?',
      helperText:
        'तुमचे सुरुवातीचे ठिकाण निवडा, खाली ठिकाणाचे नाव लिहा किंवा खालील माइक दाबून मराठी, हिंदी किंवा इंग्रजीत बोला.',
      step1Origin: '१. सुरुवातीचे ठिकाण / जवळचे मेट्रो स्टेशन',
      gpsActive: 'जवळचे स्टेशन (GPS सक्रिय)',
      detectGps: 'माझे GPS वापरा',
      refreshGps: 'GPS रीफ्रेश करा',
      step2Dest: '२. तुम्हाला कुठे जायचे आहे?',
      destPlaceholder: 'उदा. फिनिक्स मॉल, शनिवार वाडा, एफसी रोड…',
      findRouteBtn: 'मार्ग शोधा',
      quickLandmarks: 'पुण्यातील प्रसिद्ध ठिकाणे',
      doorToDoor: 'संपूर्ण प्रवास मार्ग',
      stops: 'मेट्रो स्टेशन्स',
      minMetro: 'मिनिटे मेट्रो',
      changeRoute: 'मार्ग बदला',
      boardStation: 'चढण्याचे स्टेशन',
      exitStation: 'उतरण्याचे स्टेशन',
      passengers: 'प्रवासी',
      passengerSingular: 'प्रवासी',
      passengerPlural: 'प्रवासी',
      estMetroFare: 'अंदाजे मेट्रो तिकीट दर',
      bookMetroTicket: 'मेट्रो तिकीट बुक करा',
      useMyGps: 'माझे GPS वापरा',
      gpsMissingBanner:
        'GPS अद्याप शेअर केलेले नाही — निवडलेल्या स्टेशनपासून मार्ग दाखवत आहे. तुमच्या ठिकाणापासून मार्ग पाहण्यासाठी GPS सुरू करा.',
      cabTitle: 'रिक्षा आणि कॅब पर्याय (Uber / Ola)',
      cabSubtitle: 'अंदाजे भाडे पहा आणि पिकअप-ड्रॉपसह थेट Uber किंवा Ola उघडा',
      firstMile: 'तुमचे ठिकाण → मेट्रो स्टेशन',
      lastMile: 'मेट्रो स्टेशन → गंतव्य ठिकाण',
      directCab: 'थेट कॅब (सुरुवात → शेवट)',
      bookUber: 'Uber मध्ये उघडा',
      bookOla: 'Ola मध्ये उघडा',
      cabCategories: {
        bike: 'बाईक',
        auto: 'रिक्षा',
        compact: 'मिनी कॅब',
        economy_sedan: 'सेडान',
        economy_suv: 'एसयूव्ही',
      },
      walkBox: {
        badgeNearest: 'जवळच्या मेट्रो स्टेशनचा मार्ग',
        walkTo: 'पायी जा:',
        driveTo: 'वाहन मार्ग:',
        needGpsTitle: 'जवळच्या मेट्रो स्टेशनवर जा',
        needGpsSub: 'स्टेशनपर्यंतचा थेट रस्ता आणि पायी जाण्याचे टप्पे पाहण्यासाठी GPS सुरू करा.',
        enableGpsWalk: 'स्टेशनवर जा',
        startWalk: 'सुरू करा',
        stopWalk: 'थांबवा',
        stepsBtn: 'टप्पे पहा',
        hideStepsBtn: 'लपवा',
        liveBanner: 'लाईव्ह पायी नेव्हिगेशन सुरू आहे',
        arrivedBanner: 'तुम्ही मेट्रो स्टेशनच्या प्रवेशद्वाराजवळ पोहोचला आहात!',
        walkModeLabel: 'पायी',
        driveModeLabel: 'गाडीने',
        viaRoad: 'मार्गे',
        cabEstLabel: 'स्टेशनसाठी रिक्षा व कॅब भाडे (Uber / Ola)',
      },
      bookingModal: {
        badge: 'अधिकृत पुणे मेट्रो तिकीट सेवा',
        title: 'मेट्रो तिकीट बुक करा',
        startStation: 'सुरुवातीचे स्टेशन',
        endStation: 'शेवटचे स्टेशन',
        changeAt: 'येथे बदला:',
        directLine: 'थेट मार्ग',
        fare: 'तिकीट दर',
        chooseChannel: 'पेमेंट करण्यासाठी आणि अधिकृत तिकीट मिळवण्यासाठी पर्याय निवडा:',
        whatsappTitle: 'WhatsApp वरून बुक करा',
        whatsappSub: 'अधिकृत पुणे मेट्रो (+91 94201 01990)',
        appTitle: 'पुणे मेट्रो अधिकृत अ‍ॅपद्वारे बुक करा',
        appSub: 'महामेट्रो मोबाईल तिकीट अ‍ॅप',
        cancel: 'रद्द करा',
      },
    },
    lost: {
      badge: 'पुणे मेट्रो हरवलेले व सापडलेले · स्टेशन काउंटर पडताळणी',
      title: 'तुमची वस्तू कोणत्या मेट्रो स्टेशनवर आहे ते पहा',
      subtitle:
        'हरवलेली वस्तू शोधा आणि ती कोणत्या स्टेशनवर जमा आहे ते तपासा. सुरक्षिततेसाठी फोटो व गुप्त माहिती फक्त स्टाफकडेच राहील.',
      searchPlaceholder: 'वस्तू शोधा (उदा. निळी बॅग, काळे पाकीट, बाटली, इअरबड्स)…',
      searchBtn: 'शोधा',
      showAllBtn: 'सर्व पहा',
      privacyBanner:
        'सुरक्षा नियम: ऑनलाइन फक्त वस्तूचा प्रकार आणि ती कोणत्या मेट्रो स्टेशन काउंटरवर आहे तेच दिसते. अंतिम तपासणी स्टेशनवर प्रत्यक्ष केली जाईल.',
      stationHeldAt: 'या मेट्रो स्टेशनवर आहे',
      counterLabel: 'काउंटर',
      claimItemBtn: 'ऑनलाइन क्लेम नोंदवा',
      alreadyPending: 'ऑनलाइन क्लेम स्टाफ तपासणीसाठी प्रलंबित',
      noItems: 'सध्या अशी कोणतीही नोंद सापडली नाही.',
      reportAlertBtn: 'स्टेशन डेस्कला कळवा',
      alertSavedBtn: 'अलर्ट जतन केला',
      claimFormTitle: 'ऑनलाइन क्लेम फॉर्म भरा',
      claimFormSub:
        'स्टेशन स्टाफ तुमची माहिती तपासेल आणि तुम्ही स्टेशनवर गेल्यावर प्रत्यक्ष पडताळणी करून वस्तू देईल.',
      yourName: 'तुमचे पूर्ण नाव',
      phoneLabel: 'मोबाईल नंबर',
      detailLabel: 'ओळखीची खूण (जी फक्त तुम्हाला माहीत आहे)',
      detailPlaceholder: 'उदा. लाल कीचेन, स्टिकर, ब्रँड किंवा आतील वस्तू',
      submitClaimBtn: 'क्लेम कोड मिळवा',
      cancelBtn: 'मागे जा',
      passTitle: 'ऑनलाइन क्लेम नोंदवला — आता स्टेशनवर प्रत्यक्ष पडताळणी करा',
      passSub: 'खालील मेट्रो स्टेशन काउंटरवर तुमचे मूळ ओळखपत्र घेऊन जा. स्टेशन अधिकारी वस्तू तपासून तुम्हाला परत देतील.',
      refCodeLabel: 'क्लेम संदर्भ कोड',
      visitStationTitle: 'या मेट्रो स्टेशन काउंटरवर जा',
      visitStationBody: 'स्टेशन अधिकाऱ्याला हा क्लेम कोड आणि तुमचे मूळ ओळखपत्र दाखवा.',
      doneResetBtn: 'पुन्हा हरवलेले वस्तू पहा',
    },
  },
  hi: {
    nav: {
      brand: 'मेट्रोफ़्लो पुणे',
      bookRoute: 'टिकट और मार्ग',
      lostFound: 'खोया-पाया',
      staffPortal: 'स्टाफ़ पोर्टल',
      adminPortal: 'एडमिन पोर्टल',
      signIn: 'साइन इन',
      signOut: 'लॉग आउट',
      staffShort: 'स्टाफ़',
      adminShort: 'एडमिन',
    },
    auth: {
      signInTitle: 'मेट्रोफ़्लो में साइन इन करें',
      signInSub: 'यात्री (ईमेल), स्टेशन स्टाफ़ या एडमिन (यूज़रनेम) के लिए एक ही लॉगिन',
      createTitle: 'नया यात्री खाता बनाएँ',
      createSub: 'पुणे मेट्रो के लिए ईमेल और पासवर्ड से पंजीकरण करें',
      fullNamePlaceholder: 'पूरा नाम',
      identifierPlaceholder: 'ईमेल या स्टाफ़ / एडमिन यूज़रनेम',
      passwordPlaceholder: 'पासवर्ड',
      newPasswordPlaceholder: 'पासवर्ड (कम से कम 6 अक्षर)',
      signInBtn: 'साइन इन करें',
      createBtn: 'खाता बनाएँ',
      newCommuterPrompt: 'नए यात्री हैं?',
      createLink: 'खाता बनाएँ',
      alreadyPrompt: 'पहले से खाता है?',
      signInLink: 'साइन इन करें',
      roleHint: 'साइन इन करने पर स्टाफ़ और एडमिन सीधे अपने पोर्टल पर पहुँच जाएँगे।',
    },
    command: {
      tapHoldLabel: 'बोलने के लिए टैप या होल्ड करें',
      startingMic: 'माइक शुरू हो रहा है…',
      listeningLabel: 'सुन रहा हूँ · भेजने के लिए टैप करें',
      processingLabel: 'स्थान और मार्ग खोज रहा हूँ…',
      placeholder: 'स्थान या खोई वस्तु लिखें (जैसे "फ़ीनिक्स मॉल" या "काला बटुआ")',
      run: 'खोजें',
      helperBadge: 'मराठी, हिंदी या अंग्रेज़ी में बोलें',
    },
    trip: {
      subtitle: 'पुणे मेट्रो · पर्पल और एक्वा लाइन',
      title: 'आपको कहाँ जाना है?',
      helperText:
        'अपना शुरुआती स्थान चुनें, नीचे गंतव्य लिखें या नीचे माइक दबाकर मराठी, हिंदी या अंग्रेज़ी में बोलें।',
      step1Origin: '1. शुरुआती स्थान / नजदीकी मेट्रो स्टेशन',
      gpsActive: 'नजदीकी स्टेशन (GPS सक्रिय)',
      detectGps: 'मेरा GPS उपयोग करें',
      refreshGps: 'GPS रिफ़्रेश करें',
      step2Dest: '2. आपको कहाँ जाना है?',
      destPlaceholder: 'जैसे फ़ीनिक्स मॉल, शनिवार वाड़ा, FC रोड…',
      findRouteBtn: 'मार्ग खोजें',
      quickLandmarks: 'पुणे के प्रमुख स्थान',
      doorToDoor: 'पूरा सफ़र मार्ग',
      stops: 'मेट्रो स्टेशन',
      minMetro: 'मिनट मेट्रो',
      changeRoute: 'मार्ग बदलें',
      boardStation: 'चढ़ने का स्टेशन',
      exitStation: 'उतरने का स्टेशन',
      passengers: 'यात्री',
      passengerSingular: 'यात्री',
      passengerPlural: 'यात्री',
      estMetroFare: 'अनुमानित मेट्रो किराया',
      bookMetroTicket: 'मेट्रो टिकट बुक करें',
      useMyGps: 'मेरा GPS उपयोग करें',
      gpsMissingBanner:
        'GPS अभी साझा नहीं हुआ है — चुने हुए स्टेशन से मार्ग दिखाया जा रहा है। अपने स्थान से मार्ग देखने के लिए GPS चालू करें।',
      cabTitle: 'ऑटो और कैब विकल्प (Uber / Ola)',
      cabSubtitle: 'अनुमानित किराया देखें और पिकअप-ड्रॉप के साथ सीधे Uber या Ola खोलें',
      firstMile: 'आपका स्थान → मेट्रो स्टेशन',
      lastMile: 'मेट्रो स्टेशन → गंतव्य',
      directCab: 'सीधी कैब (शुरुआत → अंत)',
      bookUber: 'Uber में खोलें',
      bookOla: 'Ola में खोलें',
      cabCategories: {
        bike: 'बाइक',
        auto: 'ऑटो',
        compact: 'मिनी कैब',
        economy_sedan: 'सेडान',
        economy_suv: 'एसयूवी',
      },
      walkBox: {
        badgeNearest: 'नजदीकी मेट्रो स्टेशन मार्ग',
        walkTo: 'पैदल जाएँ:',
        driveTo: 'सवारी मार्ग:',
        needGpsTitle: 'नजदीकी मेट्रो स्टेशन तक जाएँ',
        needGpsSub: 'स्टेशन तक लाइव पैदल रास्ता और मोड़-दर-मोड़ निर्देश देखने के लिए GPS चालू करें।',
        enableGpsWalk: 'स्टेशन जाएँ',
        startWalk: 'नेविगेट करें',
        stopWalk: 'रोकें',
        stepsBtn: 'निर्देश',
        hideStepsBtn: 'छुपाएँ',
        liveBanner: 'लाइव पैदल नेविगेशन सक्रिय है',
        arrivedBanner: 'आप मेट्रो स्टेशन के प्रवेश द्वार पर पहुँच गए हैं!',
        walkModeLabel: 'पैदल',
        driveModeLabel: 'सवारी',
        viaRoad: 'रास्ते',
        cabEstLabel: 'स्टेशन के लिए ऑटो व कैब किराया (Uber / Ola)',
      },
      bookingModal: {
        badge: 'आधिकारिक पुणे मेट्रो टिकटिंग',
        title: 'अपना मेट्रो टिकट बुक करें',
        startStation: 'शुरुआती स्टेशन',
        endStation: 'अंतिम स्टेशन',
        changeAt: 'यहाँ बदलें:',
        directLine: 'सीधी लाइन',
        fare: 'किराया',
        chooseChannel: 'भुगतान करने और आधिकारिक टिकट पाने के लिए विकल्प चुनें:',
        whatsappTitle: 'WhatsApp से बुक करें',
        whatsappSub: 'आधिकारिक पुणे मेट्रो (+91 94201 01990)',
        appTitle: 'पुणे मेट्रो आधिकारिक ऐप से बुक करें',
        appSub: 'महामेट्रो मोबाइल टिकटिंग',
        cancel: 'रद्द करें',
      },
    },
    lost: {
      badge: 'पुणे मेट्रो खोया-पाया · स्टेशन काउंटर सत्यापन',
      title: 'जानें आपकी वस्तु किस मेट्रो स्टेशन पर जमा है',
      subtitle:
        'खोई हुई वस्तु खोजें और देखें कि वह किस स्टेशन काउंटर पर रखी है। सुरक्षा के लिए फ़ोटो और गुप्त विवरण केवल स्टेशन स्टाफ़ के पास रहेंगे।',
      searchPlaceholder: 'वस्तु खोजें (जैसे नीला बैग, काला बटुआ, बोतल, ईयरबड्स)…',
      searchBtn: 'खोजें',
      showAllBtn: 'सभी दिखाएँ',
      privacyBanner:
        'सुरक्षा नियम: ऑनलाइन केवल वस्तु का प्रकार और रखने वाले मेट्रो स्टेशन काउंटर का नाम दिखता है। अंतिम जांच स्टेशन पर प्रत्यक्ष होगी।',
      stationHeldAt: 'इस मेट्रो स्टेशन पर जमा है',
      counterLabel: 'काउंटर',
      claimItemBtn: 'ऑनलाइन क्लेम दर्ज करें',
      alreadyPending: 'ऑनलाइन क्लेम स्टाफ़ समीक्षा के लिए लंबित',
      noItems: 'अभी ऐसी कोई अनक्लेम्ड वस्तु नहीं मिली।',
      reportAlertBtn: 'स्टेशन डेस्क को सूचित करें',
      alertSavedBtn: 'अलर्ट सेव हो गया',
      claimFormTitle: 'ऑनलाइन क्लेम प्री-रजिस्टर करें',
      claimFormSub:
        'स्टेशन स्टाफ़ आपके विवरण की समीक्षा करेगा और काउंटर पर आपकी प्रत्यक्ष पहचान जांच कर वस्तु सौंपेगा।',
      yourName: 'आपका पूरा नाम',
      phoneLabel: 'मोबाइल नंबर',
      detailLabel: 'पहचान का विवरण (जो केवल आप जानते हैं)',
      detailPlaceholder: 'जैसे लाल कीचेन, स्टिकर, ब्रांड या अंदर रखी चीज़',
      submitClaimBtn: 'क्लेम रेफरेंस कोड पाएँ',
      cancelBtn: 'वापस जाएँ',
      passTitle: 'ऑनलाइन क्लेम दर्ज — अब स्टेशन पर प्रत्यक्ष सत्यापन कराएँ',
      passSub: 'नीचे दिए गए मेट्रो स्टेशन काउंटर पर मूल सरकारी आईडी लेकर जाएँ। स्टेशन अधिकारी जांच कर आपकी वस्तु दे देंगे।',
      refCodeLabel: 'क्लेम रेफरेंस कोड',
      visitStationTitle: 'इस मेट्रो स्टेशन काउंटर पर जाएँ',
      visitStationBody: 'ड्यूटी पर मौजूद स्टेशन अधिकारी को यह कोड और अपना मूल पहचान पत्र दिखाएँ।',
      doneResetBtn: 'खोया-पाया सूची पर लौटें',
    },
  },
};
