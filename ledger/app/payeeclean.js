/* Ledger Desk "Look up payees": what of a bank line may be typed into an internet search (owner approved the plan Dec 22 2026).
   Plain logic, no DOM: the browser loads it as a script, the website (cloud/src/payee-lookup.js) imports it and cleans again, and the Mac
   program (home/agent/trivedi_home.py, payee_scrub) repeats the number/reference part. Tested with cloud/test/payee-clean-cases.json.

   LedgerPayee.clean(payeeName, { own: [company name, person's names, e-mail] })
     -> { q, skip, why, trimmed }
        q       the only text that may be searched ('' when skip is set)
        skip    '' or 'check' | 'transfer' | 'p2p' | 'wire' | 'cash' | 'cardpay' | 'tax' | 'person' | 'own' | 'empty'
        why     the same in plain words, for the "Needs you" list
        trimmed words of the company's or a person's name were taken out (the answer is then never "high")
   When it is not clear whether a name is a person's, it is NOT searched. */
(function (root) {
  'use strict';
  const WHY = {
    check: 'Checks are not looked up.',
    transfer: 'Transfers between accounts are not looked up.',
    p2p: 'Money sent to or from a person (Zelle, Venmo, Cash App, PayPal) is not looked up.',
    wire: 'Wires are not looked up.',
    cash: 'Cash and deposits are not looked up.',
    cardpay: 'Card payments are not looked up.',
    tax: 'This looks like a tax payment. Which tax is this?',
    person: 'This may be a person\'s name, so it was not searched.',
    own: 'This has the name of your company or of a person in it, so it was not searched.',
    empty: 'There is no business name left to search for.'
  };
  const words = s => new Set(s.split(/\s+/).filter(Boolean));
  // Words that say "this is a business" (none of them is a common family name).
  const BIZ = words(`INC LLC LLP LTD CORP CORPORATION CO COMPANY PC PLLC GROUP HOLDINGS ENTERPRISE ENTERPRISES STORE STORES SHOP SHOPPE MARKET MART MARKETPLACE SUPPLY SUPPLIES
    SERVICE SERVICES SVC SVCS SOLUTIONS SYSTEMS TECH TECHNOLOGY TECHNOLOGIES SOFTWARE DIGITAL MEDIA NETWORK NETWORKS ONLINE COMMUNICATIONS WIRELESS MOBILE TELECOM INTERNET CABLE
    HOTEL HOTELS INN SUITES MOTEL LODGE RESORT TRAVEL AIR AIRLINES AIRWAYS TAXI RENTAL RENTALS CAFE COFFEE BAKERY PIZZA PIZZERIA GRILL DINER RESTAURANT KITCHEN DELI BBQ SUSHI TAQUERIA
    BAR PUB BREWING BREWERY WINERY LIQUOR LIQUORS WINE BEER TOBACCO VAPE SMOKE FOODS FOOD GROCERY GROCERS FARMS FARM DAIRY MEATS SEAFOOD PRODUCE CANDY ICE CREAM DONUTS BAGELS
    AUTO AUTOMOTIVE MOTORS TIRE TIRES PARTS COLLISION TOWING WASH FUEL GAS OIL PETROLEUM PROPANE STATION TRAVELCENTER
    ELECTRIC ENERGY POWER WATER SEWER UTILITY UTILITIES SANITATION DISPOSAL WASTE RECYCLING
    INSURANCE ASSURANCE MUTUAL BANK BANKING CREDIT UNION FINANCIAL FINANCE CAPITAL LENDING MORTGAGE FUNDING INVESTMENTS ADVISORS ACCOUNTING CPA LEGAL ASSOCIATES AGENCY REALTY PROPERTIES PROPERTY MANAGEMENT MGMT LEASING STORAGE
    PLUMBING HEATING COOLING HVAC ELECTRICAL ROOFING PAINTING FLOORING CARPET GLASS LUMBER HARDWARE CONSTRUCTION CONTRACTING CONTRACTORS BUILDERS BUILDING REMODELING LANDSCAPING LAWN PEST CLEANING CLEANERS LAUNDRY LINEN JANITORIAL SECURITY ALARM LOCKSMITH POOL POOLS SPA SPAS ELEVATOR
    PRINTING PRINT PRINTS SIGNS GRAPHICS DESIGN STUDIO STUDIOS PHOTOGRAPHY MARKETING ADVERTISING CONSULTING STAFFING LOGISTICS FREIGHT SHIPPING EXPRESS COURIER POSTAL TRUCKING MOVING
    MEDICAL DENTAL CLINIC HOSPITAL HEALTH HEALTHCARE PHARMACY DRUG DRUGS OPTICAL VISION FITNESS GYM SALON BARBER NAILS BEAUTY FLORIST FLOWERS PET PETS VET VETERINARY
    SCHOOL ACADEMY UNIVERSITY COLLEGE CHURCH MINISTRIES FOUNDATION ASSOCIATION SOCIETY CHAMBER CLUB CITY COUNTY TOWNSHIP VILLAGE DEPARTMENT DEPT TREASURER COURT CLERK POSTOFFICE
    CENTER CENTRE PLAZA MALL OUTLET WAREHOUSE WHOLESALE DISTRIBUTING DISTRIBUTORS DISTRIBUTION MANUFACTURING MFG INDUSTRIES INDUSTRIAL EQUIPMENT TOOL TOOLS MACHINE FURNITURE APPLIANCE APPLIANCES ELECTRONICS COMPUTER COMPUTERS OFFICE DEPOT BUY DOLLAR TRADER TRADING BROTHERS BROS SONS
    THEATRE THEATER CINEMA GOLF BOWLING ARCADE PARKING TOLL TOLLWAY CHECKERS SUPERCENTER PAYMENTS PAY PAYROLL FEE FEES SUBSCRIPTION MEMBERSHIP LABS LAB DIRECT PLUS PRO USA AMERICA AMERICAN NATIONAL UNITED GLOBAL`);
  const BIZ_END = /(MART|SOFT|TECH|WARE|WORKS|DEPOT|MEDIA)$/;
  // Common first names (US, Indian, Hispanic). One of these with no business word = a person.
  const FIRST = words(`JAMES ROBERT JOHN MICHAEL DAVID WILLIAM RICHARD JOSEPH THOMAS CHARLES CHRISTOPHER DANIEL MATTHEW ANTHONY MARK DONALD STEVEN ANDREW PAUL JOSHUA KENNETH KEVIN BRIAN GEORGE TIMOTHY RONALD JASON EDWARD JEFFREY RYAN JACOB GARY NICHOLAS ERIC JONATHAN STEPHEN LARRY JUSTIN SCOTT BRANDON BENJAMIN SAMUEL GREGORY ALEXANDER PATRICK FRANK RAYMOND JACK DENNIS JERRY TYLER AARON JOSE ADAM NATHAN HENRY ZACHARY DOUGLAS PETER KYLE NOAH ETHAN JEREMY CHRISTIAN WALTER KEITH AUSTIN ROGER TERRY SEAN GERALD CARL DYLAN HAROLD JORDAN JESSE BRYAN LAWRENCE ARTHUR GABRIEL BRUCE LOGAN BILLY JOE ALAN JUAN ELIJAH WILLIE ALBERT WAYNE RANDY MASON VINCENT LIAM ROY BOBBY CALEB BRADLEY RUSSELL LUCAS MIKE DAVE STEVE CHRIS MATT DAN TOM BOB JIM JEFF GREG TONY NICK SAM BEN
    MARY PATRICIA JENNIFER LINDA ELIZABETH BARBARA SUSAN JESSICA KAREN SARAH LISA NANCY SANDRA BETTY ASHLEY EMILY KIMBERLY MARGARET DONNA MICHELLE CAROL AMANDA MELISSA DEBORAH STEPHANIE REBECCA SHARON LAURA CYNTHIA DOROTHY AMY KATHLEEN ANGELA SHIRLEY EMMA BRENDA PAMELA NICOLE ANNA SAMANTHA KATHERINE CHRISTINE DEBRA RACHEL CAROLYN JANET MARIA OLIVIA HEATHER HELEN CATHERINE DIANE JULIE VICTORIA JOYCE LAUREN KELLY CHRISTINA JOAN EVELYN JUDITH ANDREA HANNAH MEGAN CHERYL JACQUELINE MARTHA MADISON TERESA GLORIA SARA JANICE ANN KATHRYN ABIGAIL SOPHIA FRANCES JEAN ALICE JUDY ISABELLA JULIA GRACE AMBER DENISE DANIELLE MARILYN BEVERLY CHARLOTTE NATALIE THERESA DIANA BRITTANY DORIS KAYLA ALEXIS LORI MARIE TINA TAMMY CRYSTAL JENNY KATIE
    RAJ RAJESH RAMESH SURESH MAHESH DINESH MUKESH NARESH PRAKASH VIJAY AJAY SANJAY ANIL SUNIL AMIT SUMIT ROHIT MOHIT NITIN SACHIN RAHUL RAKESH MANOJ ASHOK ARUN VARUN VIKRAM VIKAS DEEPAK PANKAJ ALPESH HITESH JITENDRA JITU BHAVESH BHARAT CHIRAG DARSHAN DHAVAL HARDIK HARSH JAY JAYESH KALPESH KAUSHIK KETAN KIRAN KIRIT MANISH MAYUR MEHUL MILAN NIKHIL NILESH PARESH PARTH PIYUSH PRATIK PRAVIN SAGAR SAMIR SANDIP SHAILESH TUSHAR UMESH VIPUL VISHAL YOGESH ARJUN KRISHNA KUNAL NEIL NEEL RAVI SHIVAM ADITYA ANKIT AKASH ABHISHEK
    PRIYA POOJA NEHA SNEHA ANITA SUNITA KAVITA REKHA MEENA HEMA GEETA SEEMA NISHA ASHA USHA JYOTI BHAVNA BHUMI DIPIKA HETAL JIGNA KINJAL KRUPA MANISHA MITAL NIRALI PAYAL PINAL RINA RITA SHILPA SONAL SWATI TRUPTI ARPITA ARPIT MONA ANJALI DIVYA
    CARLOS LUIS MIGUEL JORGE PEDRO MANUEL FRANCISCO JESUS ANTONIO ALEJANDRO RICARDO EDUARDO FERNANDO ROBERTO JAVIER RAFAEL SERGIO MARIO ARTURO ENRIQUE OSCAR GUADALUPE ROSA CARMEN ANA LUZ ELENA MARTA LETICIA VERONICA YOLANDA ADRIANA GABRIELA ALEJANDRA DIEGO ANDRES PABLO HECTOR RAUL RUBEN VICTOR MOHAMMED MOHAMMAD MUHAMMAD AHMED ALI FATIMA WEI LI MING CHEN`);
  const FILLER = words('PAYMENT PAYMENTS PMT PYMT PAY PAID TO FROM BILL AUTOPAY ONLINE PURCHASE MONTHLY RENT LOAN INVOICE INV DEBIT CREDIT ACH POS RECURRING FOR REF');
  const TITLES = words('MR MRS MS MISS DR JR SR');
  const STATES = words('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY');
  // Words of a company's name that on their own say nothing about which company it is.
  const COMMON = words('THE AND OF FOR AT BY LLC INC CORP CO COMPANY LTD LLP PC PLLC GROUP HOLDINGS ENTERPRISES ENTERPRISE HOTEL HOTELS INN SUITES SUITE STUDIO STUDIOS STORE STORES SHOP SERVICES SERVICE SUPPLY MARKET MART MOTEL LODGE RESORT RESTAURANT CAFE GROCERY AUTO GAS OIL WATER ELECTRIC ENERGY INSURANCE BANK NORTH SOUTH EAST WEST CENTER MANAGEMENT PROPERTIES SMOKE VAPE COM NET ORG GMAIL YAHOO HOTMAIL OUTLOOK ICLOUD AOL');

  const tidy = s => s.replace(/\s+/g, ' ').trim();
  const squash = s => String(s || '').toUpperCase().replace(/&|\bAND\b/g, '').replace(/[^\p{L}\p{N}]/gu, '');

  // Numbers, addresses and reference ids are never searched. Safe to run again on its own result.
  function scrub(s) {
    s = String(s == null ? '' : s).normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').slice(0, 200);
    s = s.replace(/\S+@\S+/g, ' ')                                                  // e-mails (and user@host)
      .replace(/\bHTTPS?:\/\/|\bWWW\./gi, ' ').replace(/(\.(?:com|net|org|io|co|us|biz))\/\S*/gi, '$1')
      .replace(/(\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, ' ')       // phone numbers
      .replace(/\b\d{1,2}[\/-]\d{1,2}(?:[\/-]\d{2,4})?\b/g, ' ')                     // dates
      .replace(/\$\s*[\d,.]+/g, ' ')                                                  // amounts
      .replace(/\b(?:ENDING(?:\s+IN)?|CARD|ACCT|ACCOUNT|A\/C|REF(?:ERENCE)?|CONF(?:IRMATION)?|INVOICE|INV|ORDER|AUTH|SEQ|TRACE|TRN|ID|NO|NUM(?:BER)?)\b(?:\s+(?:ENDING|NUMBER|NUM|NO)\b\.?)?(?:\s+IN\b)?[\s.#:]*[A-Z-]{0,4}\d[\w-]*/gi, ' ')
      .replace(/(?:X{2,}|\*{2,}|#{2,}|\.{3,})[\s-]*\d+/gi, ' ')                        // masked card / account tails
      .replace(/#\s*[\w-]*/g, ' ')
      .replace(/\d(?:[\d .,\-]*\d)?/g, m => (m.replace(/\D/g, '').length >= 4 ? ' ' : m));   // 4 or more digits
    s = s.replace(/[^\p{L}\p{N}&'’.\- ]/gu, ' ');
    s = s.split(/\s+/).filter(t => {
      const d = t.replace(/\D/g, '').length, l = /\p{L}/u.test(t);
      if (!/[\p{L}\p{N}&]/u.test(t)) return false;
      if (d >= 4) return false;
      if (d >= 2 && l && t.length >= 5) return false;                                 // reference ids like 2K4L7Q
      return !/^X{2,}$/i.test(t);
    }).join(' ');
    return tidy(s).replace(/^[.\-' ]+|[\-' ]+$/g, '').slice(0, 70).trim();
  }

  // Bank wording that decides on its own that nothing is searched.
  function banned(u) {
    if (/\b(IRS|USATAXPYMT|EFTPS|TAXPYMT|TAXPMT|INTERNAL REVENUE|FRANCHISE TAX|SALES TAX|WITHHOLDING TAX|STATE TAX|COUNTY TAX|PROPERTY TAX|DEPT REVENUE|DEPT OF REV|DOR (PMT|PAYMENT|TAX))\b/.test(u)
      || /\bTAX ?(PMT|PYMT|PAYMT|PAYMENT|DEPOSIT|DEP)\b|\b(DEPT|DEPARTMENT) OF (REVENUE|TAXATION|TAX)\b|\bREVENUE (DEPT|SERVICE)\b|\bTREAS(URY)?\b.*\bTAX\b|\bTAX\b.*\bTREAS(URY)?\b/.test(u)) return 'tax';
    if (/\b(ZELLE|VENMO|CASH ?APP|APPLE CASH|SQC)\b/.test(u)) return 'p2p';
    if (/^\W*(CHECK|CHK|CHEQUE|CK)\b\s*(#|NO\b\.?|NUMBER\b|PAID\b|TO\b|FROM\b|\d|$)/.test(u) || /\b(CASHIERS?|COUNTER|PAID) CHECK\b|\bCHECK\s*#/.test(u)) return 'check';
    if (/\bWIRE\b/.test(u)) return 'wire';
    if (/\b(TRANSFER|XFER|TRNSFR|TRSF|TFR)\b|\b(TO|FROM) (CHK|SAV|CHECKING|SAVINGS)\b/.test(u)) return 'transfer';
    if (/\b(CREDIT C(A)?RD|CRD|CARDMEMBER SERV\w*|CARD SERVICES?)\b.*\b(PMT|PYMT|PAYMENT|EPAY|E-PAYMENT|AUTOPAY)\b|\b(PMT|PYMT|PAYMENT|EPAY|AUTOPAY)\b.*\bCARD\b|\bPAYMENT THANK YOU\b|\bONLINE PAYMENT\b|\bEPAYMENT\b|CRCARDPMT|\bCCPYMT\b/.test(u)) return 'cardpay';
    if (/^\W*(ATM|DEPOSIT)\b|\bATM (WITHDRAWAL|W\/D|WD|DEPOSIT)\b|\bCASH (WITHDRAWAL|DEPOSIT|ADVANCE|BACK)\b|\b(MOBILE|REMOTE|BRANCH|COUNTER) (DEPOSIT|CREDIT|DEBIT)\b|^\W*WITHDRAWAL\W*$/.test(u)) return 'cash';
    if (/\b(PAYROLL|SALARY|WAGES|REIMBURSE\w*)\b/.test(u) && !/\b(ADP|GUSTO|PAYCHEX|FEES?)\b/.test(u)) return 'person';
    return '';
  }

  // Bank and card-terminal wording in front of the name, and the ACH labels behind it (those carry ids and the person's own name).
  function unwrap(s) {
    let via = '';
    const co = /\b(?:ORIG\s+)?CO(?:MPANY)?\s+NAME\s*:\s*(.*?)(?=\s+(?:ORIG ID|DESC DATE|CO ENTRY DESCR|ENTRY DESCR|SEC|TRACE|EED|IND ID|IND NAME|TRN|ORIG|CO ID)\s*:|$)/i.exec(s);
    if (co) s = co[1];
    else s = s.replace(/\s(?:DES|INDN|IND NAME|INDIVIDUAL \w+|CO ID|ORIG ID|ID|REF|TRACE|TRN|CONF|MEMO|NAME|SEC|DESC DATE|CO ENTRY DESCR)\s*[:#].*$/i, '').replace(/\s(?:PPD|CCD|WEB|TEL)(?:\s+ID\b.*)?$/i, '');
    for (let i = 0; i < 8; i++) {
      const was = s;
      s = s.replace(/^\W*(?:POS|ACH|DBT|DEBIT|CREDIT|CARD|PURCHASE|CHECKCARD|CHK CARD|VISA|MASTERCARD|RECURRING|PRE-?AUTHORIZED|AUTHORIZED(?: ON)?|ELECTRONIC|EXTERNAL|ONLINE|BILL ?PAY(?:MENT)?|WITHDRAWAL|DDA)\b[\s:*\-]*/i, '').replace(/^\s*\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s*|^\s*\d{4}\s+/, '');
      const p = /^\W*(SQ|TST|SP|PP|PAYPAL|PY|IN|DD|EB|CKE|FS|IC)\s*\*+\s*/i.exec(s);
      if (p) { const k = p[1].toUpperCase(); if (k === 'PP' || k === 'PAYPAL') via = 'paypal'; else if (k === 'SQ' || k === 'IN' || k === 'PY') via = via || 'processor'; s = s.slice(p[0].length); }
      else if (/^\W*PAYPAL\b/i.test(s)) { via = 'paypal'; s = s.replace(/^\W*PAYPAL\b[\s:*\-]*(?:INST\b\s*)?/i, ''); }
      if (s === was) break;
    }
    return { s, via };
  }

  const bare = t => t.toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
  const isBiz = t => BIZ.has(t) || BIZ_END.test(t) || /\d/.test(t);

  // true = the words look like a person (or might be one).
  function looksPerson(q, raw, via) {
    let toks = q.split(' ').filter(t => /[\p{L}\p{N}]/u.test(t));
    if (toks.some(t => /\.(com|net|org|io|co|us|biz)$/i.test(t))) return false;
    let located = false;                                  // "SHOPNAME CITY ST": how card purchases are written
    if (toks.length >= 3 && STATES.has(bare(toks[toks.length - 1]))) { located = true; toks = toks.slice(0, -1); }
    const up = toks.map(bare).filter(Boolean);
    const titled = up.some(t => TITLES.has(t)) || /\bTO\b/i.test(q);
    const w = up.filter(t => !FILLER.has(t) && !TITLES.has(t));
    if (!w.length) return false;
    if (w.some(isBiz)) return false;
    if (titled) return true;
    if (w.some(t => FIRST.has(t))) return true;
    if (via === 'paypal') return true;
    if (w.length === 1) return false;
    if (/\p{L},\s*\p{L}/u.test(raw) && !located) return true;
    if (w.some(t => t.length === 1)) return true;         // initials
    if (via === 'processor') return w.length <= 4;
    if (located) return false;
    return w.length <= 4;
  }

  // Takes out the company's and people's names. -> the words that are left, and whether anything was taken.
  function withoutOwn(q, own) {
    let toks = q.split(' '), taken = false;
    const list = (Array.isArray(own) ? own : []).map(x => String(x || '').slice(0, 120)).filter(Boolean);
    for (const name of list) {                            // the whole name, however it is spaced
      const full = squash(name.replace(/@.*$/, '').replace(/\b(llc|inc|corp|co|ltd|llp|pllc)\b\.?/gi, ' '));
      if (full.length < 5) continue;
      for (let a = 0; a < toks.length; a++) {
        let joined = '';
        for (let b = a; b < toks.length; b++) {
          joined += squash(toks[b]);
          if (joined.includes(full)) { while (a < b && squash(toks.slice(a + 1, b + 1).join(' ')).includes(full)) a++; toks.splice(a, b - a + 1); taken = true; a = -1; break; }
        }
      }
    }
    const mine = new Set();
    list.forEach(name => name.replace(/[’']/g, '').toUpperCase().split(/[^\p{L}\p{N}]+/u).forEach(w => { if (w.length >= 2 && !COMMON.has(w)) mine.add(w); }));
    toks = toks.filter((t, i) => {
      const b = bare(t);
      const hit = b && (mine.has(b) || (b.endsWith('S') && mine.has(b.slice(0, -1))) || (b.length >= 5 && i === toks.length - 1 && [...mine].some(m => m.startsWith(b))));   // banks cut long names off
      if (hit) taken = true;
      return !hit;
    });
    return { q: tidy(toks.join(' ')), taken };
  }

  function clean(name, opts) {
    const raw = tidy(String(name == null ? '' : name).normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ')).slice(0, 200);
    const no = skip => ({ q: '', skip, why: WHY[skip], trimmed: false });
    const u = raw.toUpperCase();
    let skip = banned(u);
    if (skip) return no(skip);
    const w = unwrap(raw);
    skip = banned(w.s.toUpperCase());
    if (skip) return no(skip);
    let q = scrub(w.s);
    if ((q.match(/\p{L}/gu) || []).length < 2) return no('empty');
    if (looksPerson(q, w.s, w.via)) return no(w.via === 'paypal' ? 'p2p' : 'person');
    const o = withoutOwn(q, opts && opts.own);
    q = o.q;
    if (o.taken) {                                        // nothing of its own left to search for
      const left = q.split(' ').map(bare).filter(t => t && !BIZ.has(t) && !FILLER.has(t) && !STATES.has(t));
      if (!left.length) return no('own');
    }
    if ((q.match(/\p{L}/gu) || []).length < 2) return no(o.taken ? 'own' : 'empty');
    return { q, skip: '', why: '', trimmed: o.taken };
  }

  root.LedgerPayee = { clean, scrub, banned, WHY, CONSENT: 'Payee names from these books, and the town the bank prints next to them, will be typed into an internet search. Amounts, dates and account numbers are never sent.' };
})(typeof window !== 'undefined' ? window : globalThis);
