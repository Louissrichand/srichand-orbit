/* Orbit — เข้าสู่ระบบด้วยบัญชีบริษัท (Microsoft Entra ID)
 *
 * ใช้ MSAL v5 แบบ SPA + PKCE ไม่ต้องมี server และไม่มี client secret
 * ถ้าไม่ได้ตั้งค่า หรือโหลด MSAL ไม่ได้ (เช่นเปิดจากไฟล์ในเครื่อง)
 * จะรายงานว่าใช้ไม่ได้ แล้วให้แอปทำงานโหมดเครื่องเดียวต่อไป
 */
(function (global) {
  'use strict';

  var cfg = global.OrbitConfig || {};
  var app = null;      // PublicClientApplication
  var account = null;  // บัญชีที่ล็อกอินอยู่
  var ready = false;

  /* เปิดจากไฟล์ในเครื่อง (file://) ไม่มี origin ให้ลงทะเบียน redirect
   * MSAL จึงใช้ไม่ได้เลย ต้องตัดออกตั้งแต่ต้น ไม่ใช่ปล่อยให้ล้มตอนกดปุ่ม */
  function servedOverWeb() {
    var p = global.location.protocol;
    return p === 'https:' || p === 'http:';
  }

  /** ตั้งค่าครบ อยู่บนเว็บ และมีไลบรารีให้ใช้หรือยัง */
  function available() {
    return !!(cfg.clientId && cfg.tenantId && servedOverWeb() &&
              global.msal && global.msal.PublicClientApplication);
  }

  var SCOPES = ['User.Read', 'User.ReadBasic.All', 'Files.ReadWrite.All'];

  /* รหัสประจำตัวใน Orbit ต้องมาจาก object id ของ Entra เท่านั้น
   * เพราะเป็นค่าเดียวกับที่ Microsoft Graph คืนมาตอนค้นหารายชื่อ
   * ถ้าใช้ค่าอื่น คนที่ผู้ดูแลเพิ่มไว้ล่วงหน้าจะไม่เชื่อมกับตอนเขาล็อกอินจริง */
  function orbitId(oid) {
    return 'u_' + String(oid || '').replace(/[^a-z0-9]/gi, '').slice(0, 32);
  }

  function redirectUri() {
    /* ต้องตรงกับที่ลงทะเบียนไว้ใน Entra เป๊ะ ๆ
     * ตัด index.html ออกด้วย ไม่งั้นเข้าจาก /orbit/ กับ /orbit/index.html
     * จะกลายเป็นคนละ URI แล้วติด AADSTS50011 */
    var path = global.location.pathname.replace(/index\.html?$/i, '');
    return global.location.origin + path;
  }

  /** เรียกครั้งเดียวตอนบูต คืน true ถ้าล็อกอินอยู่แล้ว */
  function init() {
    if (!available()) return Promise.resolve(false);

    app = new global.msal.PublicClientApplication({
      auth: {
        clientId: cfg.clientId,
        authority: 'https://login.microsoftonline.com/' + cfg.tenantId,
        redirectUri: redirectUri(),
        navigateToLoginRequestUrl: false
      },
      /* ตรวจรอบ 2 S5 — เก็บโทเคนใน sessionStorage (อยู่แค่แท็บนี้ ปิดแท็บ/เบราว์เซอร์แล้วหาย)
       * เดิมอยู่ใน localStorage ค้างในเครื่องนานถึง 24 ชั่วโมงแม้ปิดเบราว์เซอร์แล้ว
       * ข้อจำกัด (ตรวจความปลอดภัย ธ.ค. 2026): sessionStorage ไม่ได้กัน XSS หรือเว็บอื่นบน origin เดียวกัน (github.io — S8)
       * สคริปต์บน origin เดียวกันเปิดแท็บ/กรอบของ Orbit แล้วอ่าน sessionStorage ของแท็บนั้น หรือสั่งงานแอปแทนคนที่ล็อกอินได้
       * ทางแก้จริงคือย้ายไป origin ของตัวเอง + Sites.Selected (ดู SETUP-M365.md "ความปลอดภัย")
       * ผลข้างเคียง: แท็บใหม่/เปิดเบราว์เซอร์ใหม่ต้องได้โทเคนใหม่ — ลองเงียบ ๆ ด้วย ssoSilent + loginHint ก่อน (silentSso)
       * ไม่ได้ (เบราว์เซอร์บล็อกคุกกี้ของ Microsoft ใน iframe) จึงขึ้นหน้าเข้าสู่ระบบ กดครั้งเดียวด้วยบัญชีเดิม ไม่ต้องเลือกบัญชี */
      cache: { cacheLocation: 'sessionStorage' },
      system: { iframeHashTimeout: 8000 }
    });

    var multi = false;   // หลายบัญชีในแคชและเลือกไม่ได้ = ไม่เดา ไม่ล้าง ไม่ลองเข้าแบบเงียบ
    return app.initialize()
      .then(function () { purgeLegacyCache(); return app.handleRedirectPromise(); })
      .then(function (result) {
        if (result && result.account) account = result.account;
        else {
          /* ตรวจรอบ 2 (P5) — เดิมหยิบ getAllAccounts()[0] ซึ่งเป็นบัญชีไหนก็ได้ที่ค้างในแคช (เครื่องใช้ร่วมกันแล้วเข้าผิดคน)
           * ใช้บัญชีที่ MSAL จำว่า active ก่อน ถ้าไม่มีและมีบัญชีเดียวก็ใช้อันนั้น
           * ถ้ามีหลายบัญชีและไม่รู้ว่าอันไหน ไม่เดา ให้คนเลือกบัญชีเองตอนกดเข้าสู่ระบบ (signIn ใช้ select_account) */
          var all = app.getAllAccounts();
          if (all.length) account = pickAccount(all);
          if (!account && all.length > 1) multi = true;
        }
        if (account || multi) return account;
        return silentSso();
      })
      .then(function () {
        if (account) { app.setActiveAccount(account); rememberHint(account); clearAutoTried(); }
        else if (!multi) purgeLocal(true);   // ไม่มีบัญชี (เพิ่งออกจากระบบ) = เก็บกวาดโทเคนที่ตกค้าง
        ready = true;
        return !!account;
      })
      .catch(function (e) {
        console.error('เริ่ม MSAL ไม่สำเร็จ', e);
        ready = false;
        return false;
      });
  }

  var HINT = 'orbit.auth.hint';
  function readHint() { try { return global.localStorage.getItem(HINT) || ''; } catch (e) { return ''; } }
  /* จำแค่ชื่อบัญชี (อีเมล) ไม่ใช่โทเคน ไว้เป็น loginHint ของแท็บ/รอบถัดไป ออกจากระบบแล้วลบทิ้ง (purgeLocal) */
  function rememberHint(acc) {
    try { if (acc && acc.username) global.localStorage.setItem(HINT, acc.username); } catch (e) { /* ไม่มีที่เก็บ */ }
  }
  /* P5 + S5 — เลือกบัญชีจากแคช: บัญชี active ของ MSAL → อีเมลที่จำไว้ → มีบัญชีเดียวใช้อันนั้น
   * หลายบัญชีและไม่รู้ว่าอันไหน = ไม่เดา (คืน null) ให้คนเลือกเองตอนกดเข้าสู่ระบบ */
  function pickAccount(all) {
    var act = app.getActiveAccount && app.getActiveAccount();
    if (act && all.some(function (a) { return a.homeAccountId === act.homeAccountId; })) return act;
    var hint = readHint().toLowerCase();
    var hit = hint && all.filter(function (a) { return String(a.username || '').toLowerCase() === hint; })[0];
    if (hit) return hit;
    return all.length === 1 ? all[0] : null;
  }

  /* ธ.ค. 2026 — ปิดเบราว์เซอร์แล้วเปิดใหม่ต้องกด "เข้าสู่ระบบ" ทุกครั้ง (โทเคนอยู่ใน sessionStorage ตาม S5 และ ssoSilent
   * ผ่าน iframe ใช้ไม่ได้เพราะเบราว์เซอร์บล็อกคุกกี้ของ Microsoft ในกรอบ) — เจ้าของระบบอยากให้เหมือน Asana ที่เปิดมาก็เข้าเลย
   * Orbit ไม่มี server จึงเก็บแบบ Asana ไม่ได้ ทำให้ใกล้ที่สุดโดยไม่ทิ้งโทเคนไว้ในเครื่อง: เบราว์เซอร์นี้เคยเข้าแล้ว (มี hint)
   * และยังไม่ได้ออกจากระบบ = พาไป Microsoft แล้วกลับมาเองทันที (คุกกี้ของ Microsoft ตอนเปิดทั้งหน้าไม่โดนบล็อก)
   * Microsoft ยังจำได้ = ไม่ต้องกดอะไร · ต้องกรอกรหัส/ยกเลิก = กลับมาหน้าเข้าสู่ระบบตามเดิม
   * ลองแค่ครั้งเดียวต่อแท็บ (ธงใน sessionStorage) กันวนไม่รู้จบ · เข้าสำเร็จแล้วลบธง · ออกจากระบบแล้ว hint ถูกลบ (purgeLocal) จึงไม่พาไปเอง
   * redirect ส่งเข้ามาได้เพื่อเทสต์ · คืน promise ถ้าพาไปแล้ว คืน false ถ้าไม่ลอง */
  var AUTO = 'orbit.auth.autoTried';
  function clearAutoTried() { try { global.sessionStorage.removeItem(AUTO); } catch (e) { /* ไม่มีที่เก็บ */ } }
  function autoSignIn(redirect) {
    redirect = redirect || (app && !account ? function (req) { return app.loginRedirect(req); } : null);
    var hint = readHint();
    if (!redirect || !hint) return false;
    try {
      if (global.sessionStorage.getItem(AUTO)) return false;
      global.sessionStorage.setItem(AUTO, '1');
    } catch (e) { return false; }
    try { return Promise.resolve(redirect({ scopes: SCOPES, loginHint: hint })); } catch (e) { return Promise.reject(e); }
  }

  /** S5 — แท็บใหม่ไม่มีโทเคน: ขอเงียบ ๆ จาก Microsoft ด้วยบัญชีที่เคยเข้า (ไม่มี hint = ไม่ลอง ให้คนกดเข้าสู่ระบบเอง) */
  function silentSso() {
    var hint = readHint();
    if (!hint || !app.ssoSilent) return Promise.resolve(null);
    return app.ssoSilent({ scopes: SCOPES, loginHint: hint })
      .then(function (r) { if (r && r.account) account = r.account; return account; })
      .catch(function (e) {
        /* ต้องโต้ตอบ / บล็อกคุกกี้ / หมดเวลา — ไม่ใช่ข้อผิดพลาด แค่ให้คนกดเข้าสู่ระบบ (signIn ใช้ hint เดิม ไม่ต้องเลือกบัญชี) */
        console.info('Orbit: เข้าสู่ระบบแบบเงียบไม่สำเร็จ ต้องกดเข้าสู่ระบบ', e && (e.errorCode || e.message));
        return null;
      });
  }

  /** โทเคนรุ่นเก่าที่เคยเก็บใน localStorage (ก่อน S5) ลบทิ้งทุกครั้งที่เริ่ม */
  function purgeLegacyCache() { clearMsal(global.localStorage); }
  function clearMsal(store) {
    try {
      Object.keys(store).forEach(function (k) {
        if (/^msal\./i.test(k) || k.indexOf('login.windows.net') >= 0 || k.indexOf('login.microsoftonline.com') >= 0) store.removeItem(k);
      });
    } catch (e) { /* ไม่มีที่เก็บ */ }
  }

  function signIn() {
    if (!app) return Promise.reject(new Error('ยังไม่ได้ตั้งค่าการเข้าสู่ระบบ'));
    /* เคยล็อกอินในเครื่องนี้แล้ว (แค่หมดอายุ) ใช้บัญชีเดิมเลย ไม่ต้องเลือกบัญชีซ้ำ */
    if (account) return reauth();
    /* S5 — เคยเข้าในเบราว์เซอร์นี้ (แท็บใหม่/รอบใหม่) ใช้บัญชีเดิม ไม่ต้องเลือกบัญชีซ้ำ */
    var hint = readHint();
    if (hint) return app.loginRedirect({ scopes: SCOPES, loginHint: hint });
    return app.loginRedirect({ scopes: SCOPES, prompt: 'select_account' });
  }

  /** ล้างของที่เหลือในเครื่องหลังออกจากระบบ: ร่างความเห็น ตัวบอกงานค้างส่ง รูปโปรไฟล์ ชื่อบัญชีที่จำไว้ (alsoMsal=true ล้างเฉพาะโทเคน MSAL ที่ตกค้าง)
   *  ไม่แตะค่ากำหนดหน้าจอ (ภาษา ความกว้างแถบข้าง) และไม่แตะแคชของ service worker เพราะเก็บเฉพาะไฟล์ของแอป ไม่เก็บข้อมูลองค์กรหรือคำตอบจาก Graph/SharePoint */
  function purgeLocal(alsoMsal) {
    try {
      /* ตรวจความปลอดภัย L5 — บันทึกข้อผิดพลาด (orbit.errlog) และบันทึกปัญหาการซิงก์ (orbit.sync.log) มีชื่องาน/รายละเอียดข้อผิดพลาด
       * ของบัญชีที่เพิ่งออก เดิมค้างอยู่ในเครื่องหลังออกจากระบบ (เครื่องใช้ร่วมกันคนถัดไปเปิดดูได้) */
      if (!alsoMsal) ['orbit.drafts', 'orbit.sync.pending', 'orbit.msphoto.v1', 'orbit.auth.hint', 'orbit.errlog', 'orbit.sync.log']
        .forEach(function (k) { global.localStorage.removeItem(k); });
      if (!alsoMsal) global.sessionStorage.removeItem('orbit.viewAs');
      if (alsoMsal) { clearMsal(global.localStorage); clearMsal(global.sessionStorage); }
    } catch (e) { /* ไม่มีที่เก็บ */ }
  }

  function signOut() {
    if (!app || !account) return Promise.resolve();
    purgeLocal(false);
    return app.logoutRedirect({ account: account, postLogoutRedirectUri: redirectUri() });
  }

  /* การเข้าสู่ระบบหมดอายุแบบที่ต้องให้คนกดเข้าสู่ระบบอีกครั้ง
   * ตั๋วต่ออายุของแอปแบบ SPA ใช้ได้ราว 24 ชั่วโมง พอหมด MSAL จะลองต่ออายุเงียบ ๆ ผ่าน iframe
   * ถ้าเบราว์เซอร์บล็อกคุกกี้ของเว็บอื่น (Safari, Chrome แบบเข้ม, เบราว์เซอร์ในแอป) จะรอจนหมดเวลา (timed_out)
   * ทั้งหมดนี้แก้ด้วยการเข้าสู่ระบบใหม่เท่านั้น จึงรวมเป็นเรื่องเดียว ไม่โชว์รหัส error ดิบให้คนอ่าน */
  var RELOGIN_CODES = ['timed_out', 'monitor_window_timeout', 'block_iframe_reload', 'login_required',
    'interaction_required', 'consent_required', 'no_tokens_found', 'invalid_grant', 'no_account_error'];

  function needsSignIn(e) {
    if (!e) return false;
    if (global.msal && e instanceof global.msal.InteractionRequiredAuthError) return true;
    return RELOGIN_CODES.indexOf(e.errorCode) >= 0 || RELOGIN_CODES.indexOf(e.subError) >= 0;
  }

  function expiredError(cause) {
    var err = new Error('การเข้าสู่ระบบหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง');
    err.authExpired = true;
    err.cause = cause;
    return err;
  }

  /** โทเคนสำหรับเรียก Graph — เงียบก่อน
   *
   * ต่ออายุไม่ได้ก็ไม่พาไปหน้าล็อกอินเองกลางคัน (เดิมทำแบบนั้น งานที่ยังไม่ได้ส่งขึ้นจะหาย
   * เพราะกลับมาแล้วแอปโหลดของกลางทับ) โยน error ที่ติดป้าย authExpired ให้ตัวซิงก์ตัดสินใจ
   * ตัวซิงก์จะจำไว้ว่ามีงานค้างส่ง แล้วให้คนกด "เข้าสู่ระบบอีกครั้ง" เอง */
  function token() {
    if (!app || !account) return Promise.reject(expiredError(null));
    return app.acquireTokenSilent({ scopes: SCOPES, account: account })
      .then(function (r) { return r.accessToken; })
      .catch(function (e) {
        if (needsSignIn(e)) throw expiredError(e);
        throw e;
      });
  }

  /** เข้าสู่ระบบอีกครั้งด้วยบัญชีเดิม ไม่ต้องเลือกบัญชีใหม่ถ้า Microsoft ยังจำได้ */
  function reauth() {
    if (!app) return Promise.reject(new Error('ยังไม่ได้ตั้งค่าการเข้าสู่ระบบ'));
    var hint = account ? account.username : '';
    try { if (hint) global.localStorage.setItem(HINT, hint); } catch (e) { /* ไม่มีที่เก็บ */ }
    return app.loginRedirect(hint ? { scopes: SCOPES, loginHint: hint } : { scopes: SCOPES, prompt: 'select_account' });
  }

  /** ข้อมูลผู้ใช้ที่ล็อกอินอยู่ แปลงเป็นรูปแบบที่ Orbit ใช้ */
  function profile() {
    if (!account) return null;
    var claims = account.idTokenClaims || {};
    // homeAccountId มีรูปแบบ {oid}.{tid} จึงใช้ส่วนหน้าเป็นตัวสำรองได้
    var oid = claims.oid || (account.homeAccountId || '').split('.')[0] || account.username;
    return {
      id: orbitId(oid),
      name: account.name || claims.name || account.username,
      email: account.username || claims.preferred_username || '',
      oid: oid
    };
  }

  global.OrbitAuth = {
    available: available,
    init: init,
    signIn: signIn, autoSignIn: autoSignIn,
    reauth: reauth,
    needsSignIn: needsSignIn,
    signOut: signOut, purgeLocal: purgeLocal,
    token: token,
    profile: profile,
    isSignedIn: function () { return !!account; },
    isReady: function () { return ready; },
    scopes: SCOPES, orbitId: orbitId,
    redirectUri: redirectUri
  };

})(window);
