/* ==========================================================================
   Tharushi Welarathna Counselling — Interactive Application Logic
   ========================================================================== */

(function () {
  'use strict';

  // -------------------------------------------------------------------------
  // 1. Practice Configuration (Editable here OR via Footer -> Practice Settings)
  // -------------------------------------------------------------------------
  const DEFAULT_CONFIG = {
    counsellorName: 'Tharushi Welarathna',
    whatsappNumber: '+94 77 336 9241', // Official Practice WhatsApp
    standardFee: 3000,
    lateNightFee: 5000,
    scheduleMode: 'daily', // 'daily' or 'weekends'
    timeSlots: [
      { id: '1000', label: '10:00 a.m.' },
      { id: '1130', label: '11:30 a.m.' },
      { id: '1400', label: '2:00 p.m.' },
      { id: '1600', label: '4:00 p.m.' },
      { id: '1830', label: '6:30 p.m.' },
      { id: '2030', label: '8:30 p.m.' }
    ]
  };

  const STORAGE_KEYS = {
    config: 'tw_counselling_config_v3',
    bookings: 'hw_counselling_bookings_v1'
  };

  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.config);
      if (!raw) return { ...DEFAULT_CONFIG };
      return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    } catch (_) {
      return { ...DEFAULT_CONFIG };
    }
  }

  function saveConfig(cfg) {
    try {
      localStorage.setItem(STORAGE_KEYS.config, JSON.stringify(cfg));
    } catch (_) {
      // ignore storage errors
    }
  }

  function loadBookings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.bookings);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  function saveBookings(list) {
    try {
      localStorage.setItem(STORAGE_KEYS.bookings, JSON.stringify(list));
    } catch (_) {
      // ignore storage errors
    }
  }

  let config = loadConfig();
  let bookings = loadBookings();

  // Application State
  let availableDates = [];
  let selectedDateIndex = 0;
  let selectedSlot = null; // { dateIso, dateFullLabel, dateShortLabel, slotId, timeLabel }
  let selectedReceiptFile = null;

  // -------------------------------------------------------------------------
  // 2. Formatting & WhatsApp Helpers
  // -------------------------------------------------------------------------
  function formatLKR(amount) {
    return 'LKR ' + Number(amount || 0).toLocaleString('en-LK');
  }

  function cleanPhoneDigits(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits || /^947[0-9]0000000$/.test(digits)) return '';
    if (digits.startsWith('0') && digits.length === 10) {
      return '94' + digits.slice(1);
    }
    return digits;
  }

  function buildWhatsAppUrl(message) {
    const digits = cleanPhoneDigits(config.whatsappNumber);
    const encoded = encodeURIComponent(message);
    return digits
      ? `https://wa.me/${digits}?text=${encoded}`
      : `https://wa.me/?text=${encoded}`;
  }

  function showToast(text) {
    const toast = document.getElementById('toastNotice');
    if (!toast) return;
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      toast.hidden = true;
    }, 3200);
  }

  // -------------------------------------------------------------------------
  // 3. Dynamic Calendar & Time-Slot Generation
  // -------------------------------------------------------------------------
  const DAYS_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_UPPER = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

  function isPresetUnavailable(dayOffset, slotIdx) {
    // Deterministic realistic busy slots so schedule looks natural
    // No fake 'booked' slots — every slot is open. Tharushi confirms each booking on WhatsApp.
    return false;
  }

  function isSlotHeld(dateIso, slotId) {
    // Bookings are confirmed manually on WhatsApp, so slots are never blocked locally.
    return false;
  }

  function generateUpcomingDates() {
    const list = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let cursor = new Date(today);
    cursor.setDate(cursor.getDate() + 1); // start from tomorrow
    let dayOffset = 0;

    const targetCount = config.scheduleMode === 'weekends' ? 8 : 10;

    while (list.length < targetCount && dayOffset < 45) {
      const dow = cursor.getDay();
      const isWeekend = dow === 0 || dow === 6;

      if (config.scheduleMode !== 'weekends' || isWeekend) {
        const yyyy = cursor.getFullYear();
        const mm = String(cursor.getMonth() + 1).padStart(2, '0');
        const dd = String(cursor.getDate()).padStart(2, '0');
        const dateIso = `${yyyy}-${mm}-${dd}`;

        const idxInList = list.length;
        const slots = config.timeSlots.map((s, sIdx) => {
          const held = isSlotHeld(dateIso, s.id);
          const unavail = !held && isPresetUnavailable(idxInList, sIdx);
          return {
            id: s.id,
            label: s.label,
            status: held ? 'held' : (unavail ? 'unavailable' : 'available')
          };
        });

        // Ensure at least 2 slots remain available if none booked
        if (!slots.some((s) => s.status === 'available')) {
          slots[2].status = 'available';
          slots[4].status = 'available';
        }

        list.push({
          dateIso,
          monthIndex: cursor.getMonth(),
          dowShort: DAYS_SHORT[dow],
          dayLabel: `${MONTHS_SHORT[cursor.getMonth()]} ${cursor.getDate()}`,
          fullLabel: `${DAYS_LONG[dow]}, ${MONTHS_SHORT[cursor.getMonth()]} ${cursor.getDate()}, ${yyyy}`,
          slots
        });
      }

      cursor.setDate(cursor.getDate() + 1);
      dayOffset++;
    }

    availableDates = list;
    if (selectedDateIndex >= availableDates.length) {
      selectedDateIndex = 0;
    }
  }

  function renderMonthHeader() {
    const el = document.getElementById('pickerMonthLabel');
    if (!el || !availableDates.length) return;
    const uniqueMonths = [];
    availableDates.forEach((d) => {
      const m = MONTHS_UPPER[d.monthIndex];
      if (!uniqueMonths.includes(m)) uniqueMonths.push(m);
    });
    el.textContent = uniqueMonths.slice(0, 2).join(' & ');
  }

  function renderDateStrip() {
    const strip = document.getElementById('dateStrip');
    if (!strip) return;
    strip.innerHTML = '';

    availableDates.forEach((d, idx) => {
      const hasOpen = d.slots.some((s) => s.status === 'available');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'date-card' + (idx === selectedDateIndex ? ' is-selected' : '');
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', idx === selectedDateIndex ? 'true' : 'false');
      btn.innerHTML = `
        <span class="date-dow">${d.dowShort}</span>
        <span class="date-day">${d.dayLabel}</span>
        <span class="date-status">${hasOpen ? 'AVAILABLE' : 'FULL'}</span>
      `;
      btn.addEventListener('click', () => {
        selectedDateIndex = idx;
        renderDateStrip();
        renderTimeSlots();
      });
      strip.appendChild(btn);
    });

    updateScrollThumb();
  }

  function renderTimeSlots() {
    const grid = document.getElementById('timeGrid');
    if (!grid || !availableDates[selectedDateIndex]) return;
    grid.innerHTML = '';

    const dayObj = availableDates[selectedDateIndex];

    dayObj.slots.forEach((slot) => {
      const isSelected =
        selectedSlot &&
        selectedSlot.dateIso === dayObj.dateIso &&
        selectedSlot.slotId === slot.id;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');

      if (slot.status === 'unavailable') {
        btn.className = 'time-slot is-unavailable';
        btn.disabled = true;
        btn.innerHTML = `
          <span class="slot-clock">${slot.label}</span>
          <span class="slot-tag">Booked</span>
        `;
      } else if (slot.status === 'held') {
        btn.className = 'time-slot is-held';
        btn.disabled = true;
        btn.innerHTML = `
          <span class="slot-clock">${slot.label}</span>
          <span class="slot-tag">Reserved</span>
        `;
      } else {
        btn.className = 'time-slot' + (isSelected ? ' is-selected' : '');
        btn.innerHTML = `
          <span class="slot-clock">${slot.label}</span>
          ${isSelected ? '<span class="slot-tag">SELECTED &#10003;</span>' : ''}
        `;
        btn.addEventListener('click', () => {
          selectedSlot = {
            dateIso: dayObj.dateIso,
            dateFullLabel: dayObj.fullLabel,
            dateShortLabel: `${dayObj.dowShort}, ${dayObj.dayLabel}`,
            slotId: slot.id,
            timeLabel: slot.label
          };
          renderTimeSlots();
          syncSelectedSessionUI();
          syncSubmitButtonState();
        });
      }

      grid.appendChild(btn);
    });
  }

  function syncSelectedSessionUI() {
    const continueBtn = document.getElementById('btnContinueBooking');
    const continueTxt = document.getElementById('btnContinueText');
    const box = document.getElementById('selectedSessionBox');
    const content = document.getElementById('selectedSessionContent');

    if (!selectedSlot) {
      if (continueBtn) continueBtn.disabled = true;
      if (continueTxt) continueTxt.textContent = 'Select a time to continue';
      if (box) box.classList.remove('has-selection');
      if (content) {
        content.innerHTML = `
          <p class="selected-none-title">No time selected yet</p>
          <a href="#choose-session" class="choose-time-link">Pick an available time on the left</a>
        `;
      }
      return;
    }

    if (continueBtn) continueBtn.disabled = false;
    if (continueTxt) {
      continueTxt.textContent = `Continue with ${selectedSlot.dateShortLabel} at ${selectedSlot.timeLabel}`;
    }

    if (box) box.classList.add('has-selection');
    if (content) {
      content.innerHTML = `
        <p class="selected-active-date">${selectedSlot.dateFullLabel}</p>
        <p class="selected-active-meta">${selectedSlot.timeLabel} &middot; 40-minute session &middot; ${formatLKR(config.standardFee)}</p>
        <a href="#choose-session" class="choose-time-link">Change date or time</a>
      `;
    }
  }

  function syncDynamicFeeAndPhoneLabels() {
    const feePill = document.getElementById('standardFeePill');
    const checkoutFee = document.getElementById('checkoutFeeBadge');
    if (feePill) feePill.textContent = `${formatLKR(config.standardFee)} / session`;
    if (checkoutFee) checkoutFee.textContent = `Session fee: ${formatLKR(config.standardFee)}`;

    const lateFeeEl = document.querySelector('.latenight-fee strong, .twilight-fee strong');
    if (lateFeeEl) lateFeeEl.textContent = `${formatLKR(config.lateNightFee)} per person.`;

    const digits = cleanPhoneDigits(config.whatsappNumber);
    document.querySelectorAll('.js-wa-display').forEach((el) => {
      el.textContent = digits ? `WhatsApp: ${config.whatsappNumber}` : 'Contact via WhatsApp';
    });
  }

  function updateScrollThumb() {
    const strip = document.getElementById('dateStrip');
    const thumb = document.getElementById('dateProgressThumb');
    if (!strip || !thumb) return;
    const maxScroll = strip.scrollWidth - strip.clientWidth;
    if (maxScroll <= 0) {
      thumb.style.transform = 'translateX(0%)';
      return;
    }
    const ratio = strip.scrollLeft / maxScroll;
    thumb.style.transform = `translateX(${ratio * 115}%)`;
  }

  // -------------------------------------------------------------------------
  // 4. Checkout Form, Receipt Upload & Bank Account Copy
  // -------------------------------------------------------------------------
  function syncSubmitButtonState() {
    const btn = document.getElementById('btnSubmitBooking');
    const nameVal = document.getElementById('clientName')?.value.trim();
    const waVal = document.getElementById('clientWhatsApp')?.value.trim();
    const checked = document.getElementById('confirmReceiptCheck')?.checked;

    const ready = Boolean(selectedSlot && nameVal && waVal && checked);
    if (btn) btn.disabled = !ready;
  }

  function setupFileUpload() {
    const fileInput = document.getElementById('receiptFile');
    const chosenName = document.getElementById('fileChosenName');
    const clearBtn = document.getElementById('btnClearFile');
    const previewWrap = document.getElementById('receiptPreviewWrap');

    if (!fileInput) return;

    function clearSelectedFile() {
      fileInput.value = '';
      selectedReceiptFile = null;
      if (chosenName) chosenName.textContent = 'No file chosen';
      if (clearBtn) clearBtn.hidden = true;
      if (previewWrap) {
        previewWrap.hidden = true;
        previewWrap.innerHTML = '';
      }
      syncSubmitButtonState();
    }

    fileInput.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) {
        clearSelectedFile();
        return;
      }

      const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
      if (!validTypes.includes(file.type) && !/\.(jpe?g|png|webp|pdf)$/i.test(file.name)) {
        showFormError('Please select a JPG, PNG, WebP image or PDF receipt.');
        clearSelectedFile();
        return;
      }

      if (file.size > 5 * 1024 * 1024) {
        showFormError('Receipt file exceeds 5 MB. Please upload a smaller image or PDF.');
        clearSelectedFile();
        return;
      }

      hideFormError();
      selectedReceiptFile = file;
      const kb = (file.size / 1024).toFixed(0);
      if (chosenName) chosenName.textContent = `${file.name} (${kb} KB)`;
      if (clearBtn) clearBtn.hidden = false;

      if (previewWrap) {
        previewWrap.hidden = false;
        if (file.type.startsWith('image/')) {
          const url = URL.createObjectURL(file);
          previewWrap.innerHTML = `
            <img src="${url}" alt="Receipt preview" />
            <span><strong>Receipt attached:</strong> ${escapeHtml(file.name)} &mdash; ready to verify.</span>
          `;
        } else {
          previewWrap.innerHTML = `
            <span><strong>PDF Receipt attached:</strong> ${escapeHtml(file.name)} (${kb} KB) &mdash; ready to verify.</span>
          `;
        }
      }

      syncSubmitButtonState();
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', clearSelectedFile);
    }
  }

  function showFormError(msg) {
    const banner = document.getElementById('formErrorBanner');
    if (!banner) return;
    banner.textContent = msg;
    banner.hidden = false;
  }

  function hideFormError() {
    const banner = document.getElementById('formErrorBanner');
    if (banner) banner.hidden = true;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function setupBookingForm() {
    const form = document.getElementById('bookingForm');
    if (!form) return;

    ['clientName', 'clientWhatsApp', 'confirmReceiptCheck'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', syncSubmitButtonState);
        el.addEventListener('change', syncSubmitButtonState);
      }
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      hideFormError();

      if (!selectedSlot) {
        showFormError('Please select an available session date and time above first.');
        document.getElementById('choose-session')?.scrollIntoView({ behavior: 'smooth' });
        return;
      }

      const name = document.getElementById('clientName').value.trim();
      const whatsapp = document.getElementById('clientWhatsApp').value.trim();
      const email = document.getElementById('clientEmail').value.trim();
      const note = document.getElementById('clientNote').value.trim();
      const methodEl = form.querySelector('input[name="sessionMethod"]:checked');
      const method = methodEl ? methodEl.value : 'Zoom';
      const confirmed = document.getElementById('confirmReceiptCheck').checked;

      if (!name || !whatsapp) {
        showFormError('Please enter your full name and WhatsApp number.');
        return;
      }

      if (!confirmed) {
        showFormError('Please tick the confirmation box to verify your transfer receipt.');
        return;
      }

      const refId = 'TW-' + Math.floor(100000 + Math.random() * 900000);
      const record = {
        refId,
        createdAt: new Date().toISOString(),
        dateIso: selectedSlot.dateIso,
        dateFullLabel: selectedSlot.dateFullLabel,
        slotId: selectedSlot.slotId,
        timeLabel: selectedSlot.timeLabel,
        fee: config.standardFee,
        clientName: name,
        clientWhatsApp: whatsapp,
        clientEmail: email,
        method,
        note,
        receiptName: selectedReceiptFile ? selectedReceiptFile.name : 'Will send on WhatsApp'
      };

      bookings.unshift(record);
      saveBookings(bookings);

      // Prepare WhatsApp confirmation message
      const waMsg = [
        `Hello Tharushi, I would like to book a counselling session (${refId}). Please confirm my booking.`,
        ``,
        `*Date:* ${record.dateFullLabel}`,
        `*Time:* ${record.timeLabel} (40 mins)`,
        `*Fee:* ${formatLKR(record.fee)}`,
        `*Name:* ${record.clientName}`,
        `*WhatsApp:* ${record.clientWhatsApp}`,
        record.clientEmail ? `*Email:* ${record.clientEmail}` : null,
        `*Method:* ${record.method}`,
        record.note ? `*Note:* ${record.note}` : null,
        ``,
        `I will send my bank-transfer slip in this chat. Thank you!`
      ].filter(Boolean).join('\n');

      const summaryEl = document.getElementById('bookingSuccessSummary');
      if (summaryEl) {
        summaryEl.innerHTML = `
          <p style="margin:0 0 0.4rem;"><strong>Booking Ref:</strong> ${escapeHtml(refId)}</p>
          <p style="margin:0 0 0.4rem;"><strong>Session:</strong> ${escapeHtml(record.dateFullLabel)} at ${escapeHtml(record.timeLabel)}</p>
          <p style="margin:0 0 0.4rem;"><strong>Client:</strong> ${escapeHtml(record.clientName)} (${escapeHtml(record.clientWhatsApp)})</p>
          <p style="margin:0 0 0.4rem;"><strong>Platform:</strong> ${escapeHtml(record.method)}</p>
          <p style="margin:0;"><strong>Receipt:</strong> ${escapeHtml(record.receiptName)}</p>
        `;
      }

      const waUrl = buildWhatsAppUrl(waMsg);
      const waBtn = document.getElementById('btnSendBookingToWa');
      if (waBtn) {
        waBtn.href = waUrl;
      }
      // Open WhatsApp straight away with all booking details pre-filled for Tharushi
      window.open(waUrl, '_blank', 'noopener');

      // Reset form & refresh calendar so slot shows RESERVED
      selectedSlot = null;
      form.reset();
      document.getElementById('btnClearFile')?.click();
      generateUpcomingDates();
      renderDateStrip();
      renderTimeSlots();
      syncSelectedSessionUI();
      syncSubmitButtonState();

      openModal('bookingSuccessModal');
    });
  }

  // -------------------------------------------------------------------------
  // 5. PHQ-9 & DASS-21 Clinical Self-Checks (100% Client-Side & Private)
  // -------------------------------------------------------------------------
  const PHQ9_ITEMS = [
    'Little interest or pleasure in doing things',
    'Feeling down, depressed, or hopeless',
    'Trouble falling or staying asleep, or sleeping too much',
    'Feeling tired or having little energy',
    'Poor appetite or overeating',
    'Feeling bad about yourself — or that you are a failure or have let yourself or your family down',
    'Trouble concentrating on things, such as reading or watching television',
    'Moving or speaking so slowly that other people could have noticed — or the opposite, being so fidgety or restless that you have been moving around a lot more than usual',
    'Thoughts that you would be better off dead, or of hurting yourself in some way'
  ];

  const PHQ9_OPTIONS = [
    { val: 0, label: 'Not at all (0)' },
    { val: 1, label: 'Several days (1)' },
    { val: 2, label: 'More than half the days (2)' },
    { val: 3, label: 'Nearly every day (3)' }
  ];

  let phq9Answers = Array(9).fill(null);

  function renderPhq9() {
    const container = document.getElementById('phq9QuestionsContainer');
    if (!container) return;
    container.innerHTML = '';

    PHQ9_ITEMS.forEach((item, qIdx) => {
      const card = document.createElement('div');
      card.className = 'q-card';
      const optsHtml = PHQ9_OPTIONS.map((opt) => {
        const active = phq9Answers[qIdx] === opt.val ? ' is-active' : '';
        return `<button type="button" class="q-opt-btn${active}" data-phq-q="${qIdx}" data-phq-v="${opt.val}">${opt.label}</button>`;
      }).join('');

      card.innerHTML = `
        <p class="q-text">${qIdx + 1}. ${item}</p>
        <div class="q-options">${optsHtml}</div>
      `;
      container.appendChild(card);
    });

    container.querySelectorAll('[data-phq-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = Number(btn.getAttribute('data-phq-q'));
        const v = Number(btn.getAttribute('data-phq-v'));
        phq9Answers[q] = v;
        renderPhq9();
        updatePhq9Summary();
      });
    });

    updatePhq9Summary();
  }

  function updatePhq9Summary() {
    const answered = phq9Answers.filter((v) => v !== null).length;
    const fill = document.getElementById('phq9ProgressFill');
    const txt = document.getElementById('phq9ProgressText');
    const resBox = document.getElementById('phq9ResultBox');

    if (fill) fill.style.width = `${Math.round((answered / 9) * 100)}%`;
    if (txt) txt.textContent = `${answered} of 9 answered`;

    if (!resBox) return;
    if (answered < 9) {
      resBox.hidden = true;
      return;
    }

    const total = phq9Answers.reduce((a, b) => a + b, 0);
    let band = 'Minimal mood symptoms';
    let guidance = 'Your responses suggest minimal depressive symptoms right now. Continuing healthy routines and reflective self-care is beneficial.';

    if (total >= 20) {
      band = 'Severe depressive symptoms';
      guidance = 'You have been carrying heavy distress recently. Speaking promptly with a professional counsellor or doctor can provide structured relief and support.';
    } else if (total >= 15) {
      band = 'Moderately severe symptoms';
      guidance = 'Your score indicates significant emotional strain over the last two weeks. Active counselling support is strongly recommended.';
    } else if (total >= 10) {
      band = 'Moderate mood symptoms';
      guidance = 'Your responses suggest moderate emotional heaviness. A private 1-on-1 counselling conversation can help unpack what you are experiencing.';
    } else if (total >= 5) {
      band = 'Mild mood symptoms';
      guidance = 'You may be experiencing mild low mood or fatigue. Talking things through early in a supportive space can help restore clarity.';
    }

    const item9Alert = phq9Answers[8] > 0
      ? `<p style="margin:0.65rem 0 0;padding:0.65rem 0.85rem;background:#F4EAE6;border-radius:10px;color:#6E3D32;font-weight:600;font-size:0.82rem;">Because you noted heavy thoughts on Question 9, please remember immediate, caring support is available 24/7 for free in Sri Lanka at <strong>1926</strong> (National Mental Health Helpline) or <strong>1333</strong> (CCCline).</p>`
      : '';

    resBox.hidden = false;
    resBox.innerHTML = `
      <p class="result-score-headline">PHQ-9 Score: ${total} / 27 &mdash; ${band}</p>
      <p style="margin:0;font-size:0.88rem;color:var(--text-ink);">${guidance}</p>
      ${item9Alert}
      <p class="result-disclaimer">Note: This self-check is an educational screening tool, not a clinical diagnosis. Your answers never leave your device.</p>
    `;
  }

  // DASS-21 Items & Subscales (D = Depression, A = Anxiety, S = Stress)
  const DASS21_ITEMS = [
    { scale: 'S', text: 'I found it hard to wind down' },
    { scale: 'A', text: 'I was aware of dryness of my mouth' },
    { scale: 'D', text: 'I couldn’t seem to experience any positive feeling at all' },
    { scale: 'A', text: 'I experienced breathing difficulty (e.g. excessively rapid breathing, breathlessness in the absence of physical exertion)' },
    { scale: 'D', text: 'I found it difficult to work up the initiative to do things' },
    { scale: 'S', text: 'I tended to over-react to situations' },
    { scale: 'A', text: 'I experienced trembling (e.g. in the hands)' },
    { scale: 'S', text: 'I felt that I was using a lot of nervous energy' },
    { scale: 'A', text: 'I was worried about situations in which I might panic and make a fool of myself' },
    { scale: 'D', text: 'I felt that I had nothing to look forward to' },
    { scale: 'S', text: 'I found myself getting agitated' },
    { scale: 'S', text: 'I found it difficult to relax' },
    { scale: 'D', text: 'I felt down-hearted and blue' },
    { scale: 'S', text: 'I was intolerant of anything that kept me from getting on with what I was doing' },
    { scale: 'A', text: 'I felt I was close to panic' },
    { scale: 'D', text: 'I was unable to become enthusiastic about anything' },
    { scale: 'D', text: 'I felt I wasn’t worth much as a person' },
    { scale: 'S', text: 'I felt that I was rather touchy' },
    { scale: 'A', text: 'I was aware of the action of my heart in the absence of physical exertion (e.g. sense of heart rate increase)' },
    { scale: 'A', text: 'I felt scared without any good reason' },
    { scale: 'D', text: 'I felt that life was meaningless' }
  ];

  const DASS21_OPTIONS = [
    { val: 0, label: 'Did not apply (0)' },
    { val: 1, label: 'Some of the time (1)' },
    { val: 2, label: 'Good part of time (2)' },
    { val: 3, label: 'Most of the time (3)' }
  ];

  let dass21Answers = Array(21).fill(null);

  function classifyDass(scale, score) {
    if (scale === 'D') {
      if (score >= 28) return 'Extremely Severe';
      if (score >= 21) return 'Severe';
      if (score >= 14) return 'Moderate';
      if (score >= 10) return 'Mild';
      return 'Normal';
    }
    if (scale === 'A') {
      if (score >= 20) return 'Extremely Severe';
      if (score >= 15) return 'Severe';
      if (score >= 10) return 'Moderate';
      if (score >= 8) return 'Mild';
      return 'Normal';
    }
    // Stress
    if (score >= 34) return 'Extremely Severe';
    if (score >= 26) return 'Severe';
    if (score >= 19) return 'Moderate';
    if (score >= 15) return 'Mild';
    return 'Normal';
  }

  function renderDass21() {
    const container = document.getElementById('dass21QuestionsContainer');
    if (!container) return;
    container.innerHTML = '';

    DASS21_ITEMS.forEach((item, qIdx) => {
      const card = document.createElement('div');
      card.className = 'q-card';
      const optsHtml = DASS21_OPTIONS.map((opt) => {
        const active = dass21Answers[qIdx] === opt.val ? ' is-active-teal' : '';
        return `<button type="button" class="q-opt-btn${active}" data-dass-q="${qIdx}" data-dass-v="${opt.val}">${opt.label}</button>`;
      }).join('');

      card.innerHTML = `
        <p class="q-text">${qIdx + 1}. ${item.text}</p>
        <div class="q-options">${optsHtml}</div>
      `;
      container.appendChild(card);
    });

    container.querySelectorAll('[data-dass-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = Number(btn.getAttribute('data-dass-q'));
        const v = Number(btn.getAttribute('data-dass-v'));
        dass21Answers[q] = v;
        renderDass21();
        updateDass21Summary();
      });
    });

    updateDass21Summary();
  }

  function updateDass21Summary() {
    const answered = dass21Answers.filter((v) => v !== null).length;
    const fill = document.getElementById('dass21ProgressFill');
    const txt = document.getElementById('dass21ProgressText');
    const resBox = document.getElementById('dass21ResultBox');

    if (fill) fill.style.width = `${Math.round((answered / 21) * 100)}%`;
    if (txt) txt.textContent = `${answered} of 21 answered`;

    if (!resBox) return;
    if (answered < 21) {
      resBox.hidden = true;
      return;
    }

    let dSum = 0;
    let aSum = 0;
    let sSum = 0;

    DASS21_ITEMS.forEach((item, idx) => {
      const val = dass21Answers[idx] || 0;
      if (item.scale === 'D') dSum += val;
      if (item.scale === 'A') aSum += val;
      if (item.scale === 'S') sSum += val;
    });

    // Standard DASS-21 multiplies 7-item subscale sums by 2
    const dScore = dSum * 2;
    const aScore = aSum * 2;
    const sScore = sSum * 2;

    resBox.hidden = false;
    resBox.innerHTML = `
      <p class="result-score-headline">Your DASS-21 Wellbeing Profile</p>
      <div class="dass-bars">
        <div class="dass-subcard">
          <h4>Depression</h4>
          <strong>${dScore}</strong>
          <span>${classifyDass('D', dScore)}</span>
        </div>
        <div class="dass-subcard">
          <h4>Anxiety</h4>
          <strong>${aScore}</strong>
          <span>${classifyDass('A', aScore)}</span>
        </div>
        <div class="dass-subcard">
          <h4>Stress</h4>
          <strong>${sScore}</strong>
          <span>${classifyDass('S', sScore)}</span>
        </div>
      </div>
      <p class="result-disclaimer">Scores are multiplied by 2 per standard DASS-21 clinical convention. This tool helps you reflect on recent stress, anxiety, and mood — it is not a medical diagnosis, and all results remain strictly on your device.</p>
    `;
  }

  // -------------------------------------------------------------------------
  // 6. Modals, Lightbox, Practice Settings & Direct WhatsApp Triggers
  // -------------------------------------------------------------------------
  function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    if (id === 'adminModal') populateAdminModal();
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeAllModals() {
    document.querySelectorAll('.modal-backdrop').forEach((m) => {
      m.hidden = true;
    });
    document.body.style.overflow = '';
  }

  function populateAdminModal() {
    const waInput = document.getElementById('cfgWhatsApp');
    const stdInput = document.getElementById('cfgStandardFee');
    const lateInput = document.getElementById('cfgLateFee');
    const modeSelect = document.getElementById('cfgScheduleMode');
    const listEl = document.getElementById('adminBookingsList');

    if (waInput) waInput.value = config.whatsappNumber || '';
    if (stdInput) stdInput.value = config.standardFee;
    if (lateInput) lateInput.value = config.lateNightFee;
    if (modeSelect) modeSelect.value = config.scheduleMode;

    if (listEl) {
      if (!bookings.length) {
        listEl.innerHTML = `<p style="margin:0;color:var(--text-muted);">No bookings held on this device yet.</p>`;
      } else {
        listEl.innerHTML = bookings.map((b, idx) => `
          <div class="admin-booking-row">
            <div>
              <strong>${escapeHtml(b.refId)} &mdash; ${escapeHtml(b.clientName)}</strong> (${escapeHtml(b.clientWhatsApp)})<br/>
              <span>${escapeHtml(b.dateFullLabel)} at ${escapeHtml(b.timeLabel)} &middot; ${escapeHtml(b.method)} &middot; Receipt: ${escapeHtml(b.receiptName)}</span>
            </div>
            <button type="button" class="btn-secondary" data-release-idx="${idx}" style="padding:0.35rem 0.7rem;font-size:0.75rem;">Release slot</button>
          </div>
        `).join('');

        listEl.querySelectorAll('[data-release-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.getAttribute('data-release-idx'));
            bookings.splice(idx, 1);
            saveBookings(bookings);
            generateUpcomingDates();
            renderDateStrip();
            renderTimeSlots();
            populateAdminModal();
            showToast('Slot released back to available.');
          });
        });
      }
    }
  }

  function setupInteractions() {
    // Year
    const yr = document.getElementById('footerYear');
    if (yr) yr.textContent = String(new Date().getFullYear());

    // Continue button scroll to checkout
    document.getElementById('btnContinueBooking')?.addEventListener('click', () => {
      document.getElementById('booking-checkout')?.scrollIntoView({ behavior: 'smooth' });
      if (window.innerWidth > 768) {
        setTimeout(() => document.getElementById('clientName')?.focus({ preventScroll: true }), 450);
      }
    });

    // Date horizontal scroller controls
    const strip = document.getElementById('dateStrip');
    if (strip) {
      strip.addEventListener('scroll', updateScrollThumb, { passive: true });
      document.getElementById('scrollDatesLeft')?.addEventListener('click', () => {
        strip.scrollBy({ left: -190, behavior: 'smooth' });
      });
      document.getElementById('scrollDatesRight')?.addEventListener('click', () => {
        strip.scrollBy({ left: 190, behavior: 'smooth' });
      });
    }

    // Copy Bank Account Numbers
    document.querySelectorAll('[data-copy]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const val = btn.getAttribute('data-copy');
        try {
          await navigator.clipboard.writeText(val);
          const prev = btn.textContent;
          btn.textContent = 'Copied!';
          setTimeout(() => { btn.textContent = prev; }, 1600);
          showToast(`Copied account number: ${val}`);
        } catch (_) {
          showToast(`Account number: ${val}`);
        }
      });
    });

    // Direct WhatsApp links (Connect & Special Note)
    document.querySelectorAll('.js-whatsapp-direct').forEach((link) => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const ctx = link.getAttribute('data-wa-context');
        const msg = ctx === 'late-night'
          ? `Hello Tharushi, I would like to inquire about scheduling a Late-Night Counselling Session (after 10:00 PM — ${formatLKR(config.lateNightFee)}).`
          : `Hello Tharushi, I visited your counselling website and would like to inquire about an online session.`;
        window.open(buildWhatsAppUrl(msg), '_blank', 'noopener');
      });
    });

    // Late-Night "Notify me via WhatsApp" button
    document.getElementById('btnLateNightWhatsApp')?.addEventListener('click', () => {
      const pref = document.getElementById('lateNightPrefInput')?.value.trim();
      const msg = [
        `Hello Tharushi, I would like to book a *Late-Night Counselling Session (After 10:00 PM)*.`,
        pref ? `Preferred Night / Time: ${pref}` : null,
        `Noted Fee: ${formatLKR(config.lateNightFee)} per person.`,
        `Please let me know available slots.`
      ].filter(Boolean).join('\n');
      window.open(buildWhatsAppUrl(msg), '_blank', 'noopener');
    });

    // Workshop Inquiry via WhatsApp
    document.getElementById('btnWorkshopWhatsApp')?.addEventListener('click', () => {
      const org = document.getElementById('workshopOrgInput')?.value.trim();
      const msg = [
        `Hello Tharushi, I would like to inquire about organizing a Mental Wellbeing Workshop.`,
        org ? `Organization / Details: ${org}` : null
      ].filter(Boolean).join('\n');
      window.open(buildWhatsAppUrl(msg), '_blank', 'noopener');
    });

    // Modal Open Triggers
    document.querySelectorAll('[data-open-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openModal(btn.getAttribute('data-open-modal'));
      });
    });

    // Lightbox Triggers
    document.querySelectorAll('[data-lightbox-src]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const src = btn.getAttribute('data-lightbox-src');
        const cap = btn.getAttribute('data-lightbox-caption') || '';
        const img = document.getElementById('lightboxImg');
        const capEl = document.getElementById('lightboxCaption');
        if (img) {
          img.src = src;
          img.alt = cap;
        }
        if (capEl) capEl.textContent = cap;
        openModal('lightboxModal');
      });
    });

    // Close Modal Buttons & Backdrop Click
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', closeAllModals);
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeAllModals();
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAllModals();
    });

    // PHQ-9 & DASS-21 Reset + Book Session Buttons
    document.getElementById('btnResetPhq9')?.addEventListener('click', () => {
      phq9Answers = Array(9).fill(null);
      renderPhq9();
    });

    document.getElementById('btnBookFromPhq9')?.addEventListener('click', () => {
      const answered = phq9Answers.filter((v) => v !== null).length;
      if (answered === 9) {
        const total = phq9Answers.reduce((a, b) => a + b, 0);
        const noteEl = document.getElementById('clientNote');
        if (noteEl && !noteEl.value.trim()) {
          noteEl.value = `Completed PHQ-9 self-check on website (Score: ${total}/27) and would like to talk things through.`;
        }
      }
      closeAllModals();
      document.getElementById('choose-session')?.scrollIntoView({ behavior: 'smooth' });
    });

    document.getElementById('btnResetDass21')?.addEventListener('click', () => {
      dass21Answers = Array(21).fill(null);
      renderDass21();
    });

    document.getElementById('btnBookFromDass21')?.addEventListener('click', () => {
      closeAllModals();
      document.getElementById('choose-session')?.scrollIntoView({ behavior: 'smooth' });
    });

    // Save & Reset Practice Settings
    document.getElementById('btnSaveSettings')?.addEventListener('click', () => {
      const wa = document.getElementById('cfgWhatsApp')?.value.trim() || DEFAULT_CONFIG.whatsappNumber;
      const std = Number(document.getElementById('cfgStandardFee')?.value) || DEFAULT_CONFIG.standardFee;
      const late = Number(document.getElementById('cfgLateFee')?.value) || DEFAULT_CONFIG.lateNightFee;
      const mode = document.getElementById('cfgScheduleMode')?.value || 'daily';

      config = {
        ...config,
        whatsappNumber: wa,
        standardFee: std,
        lateNightFee: late,
        scheduleMode: mode
      };
      saveConfig(config);

      selectedDateIndex = 0;
      selectedSlot = null;
      generateUpcomingDates();
      renderMonthHeader();
      renderDateStrip();
      renderTimeSlots();
      syncSelectedSessionUI();
      syncDynamicFeeAndPhoneLabels();
      closeAllModals();
      showToast('Practice settings saved!');
    });

    document.getElementById('btnResetSettings')?.addEventListener('click', () => {
      config = { ...DEFAULT_CONFIG };
      saveConfig(config);
      populateAdminModal();
      generateUpcomingDates();
      renderMonthHeader();
      renderDateStrip();
      renderTimeSlots();
      syncSelectedSessionUI();
      syncDynamicFeeAndPhoneLabels();
      showToast('Restored default practice settings.');
    });

    // Support URL hash / query shortcut (?admin=1)
    if (window.location.search.includes('admin=1')) {
      openModal('adminModal');
    }
  }

  // -------------------------------------------------------------------------
  // 7. Boot Application
  // -------------------------------------------------------------------------
  function setupMobileMenu() {
    const btn = document.getElementById('mobileMenuBtn');
    const drawer = document.getElementById('mobileNavDrawer');
    if (!btn || !drawer) return;

    function closeDrawer() {
      drawer.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
    }

    btn.addEventListener('click', () => {
      const isOpen = !drawer.hidden;
      if (isOpen) {
        closeDrawer();
      } else {
        drawer.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
      }
    });

    drawer.querySelectorAll('a, [data-open-modal]').forEach((el) => {
      el.addEventListener('click', closeDrawer);
    });
  }

  function setupBreathingGuide() {
    const el = document.getElementById('breathGuideText');
    if (!el) return;
    let inhale = true;
    setInterval(() => {
      inhale = !inhale;
      el.textContent = inhale
        ? 'Breathe in gently \u00b7 Safe space'
        : 'Exhale slowly \u00b7 At your own pace';
    }, 4000);
  }

  function init() {
    generateUpcomingDates();
    renderMonthHeader();
    renderDateStrip();
    renderTimeSlots();
    syncSelectedSessionUI();
    syncDynamicFeeAndPhoneLabels();
    setupFileUpload();
    setupBookingForm();
    renderPhq9();
    renderDass21();
    setupInteractions();
    setupMobileMenu();
    setupBreathingGuide();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
