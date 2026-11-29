// ===== SECRET KREEP MODE =====
// Check URL parameter and localStorage for secret kreep mode
function initKreepMode() {
  const urlParams = new URLSearchParams(window.location.search);
  const kreepParam = urlParams.get('kreep');

  if (kreepParam === '1') {
    localStorage.setItem('kreep', '1');
  } else if (kreepParam === '0') {
    localStorage.removeItem('kreep');
  }

  return localStorage.getItem('kreep') === '1';
}

function isKreepMode() {
  return localStorage.getItem('kreep') === '1';
}

function getAppName() {
  return isKreepMode() ? 'Kreep' : 'Keep Clone';
}

// Initialize kreep mode on load
initKreepMode();

// ===== INTERNATIONALIZATION (i18n) =====
// Cache-busting token — keep in sync with package.json "version". Appended to
// asset URLs so a new release forces browsers to refetch (dislodges anything a
// browser cached under an older, long-lived Cache-Control).
const APP_VERSION = '1.5.0';
let currentLocale = localStorage.getItem('locale') || 'en'; // Default to English
let translations = {};

// Replace app name in translations based on kreep mode
function applyAppNameToTranslations(obj) {
  if (!isKreepMode()) return obj;

  const appName = getAppName();
  const replaceInString = (str) => str.replace(/Keep Clone/g, appName);

  const processValue = (value) => {
    if (typeof value === 'string') {
      return replaceInString(value);
    } else if (Array.isArray(value)) {
      return value.map(processValue);
    } else if (typeof value === 'object' && value !== null) {
      const result = {};
      for (const key in value) {
        result[key] = processValue(value[key]);
      }
      return result;
    }
    return value;
  };

  return processValue(obj);
}

// Load translation file for current locale
async function loadTranslations(locale) {
  try {
    const response = await fetch(`/locales/${locale}.json?v=${APP_VERSION}`);
    if (response.ok) {
      let loadedTranslations = await response.json();
      translations = applyAppNameToTranslations(loadedTranslations);
      currentLocale = locale;
      localStorage.setItem('locale', locale);
      return true;
    }
  } catch (error) {
    console.error(`Failed to load translations for ${locale}:`, error);
  }
  return false;
}

// Translate function - supports nested keys like "auth.login_title"
function t(key) {
  const keys = key.split('.');
  let value = translations;

  for (const k of keys) {
    if (value && typeof value === 'object' && k in value) {
      value = value[k];
    } else {
      console.warn(`Translation missing for key: ${key}`);
      return key; // Return key if translation not found
    }
  }

  return value;
}

// Update meta tags with translated content
function updateMetaTags() {
  document.title = t('meta.title');
  document.querySelector('meta[name="description"]').setAttribute('content', t('meta.description'));
  document.querySelector('meta[name="keywords"]').setAttribute('content', t('meta.keywords'));
  document.querySelector('meta[property="og:title"]').setAttribute('content', t('meta.og_title'));
  document.querySelector('meta[property="og:description"]').setAttribute('content', t('meta.og_description'));
  document.querySelector('meta[name="twitter:title"]').setAttribute('content', t('meta.twitter_title'));
  document.querySelector('meta[name="twitter:description"]').setAttribute('content', t('meta.twitter_description'));
  document.documentElement.setAttribute('lang', currentLocale);
}

// Icon buttons only have a tooltip; give them the same translated text as
// accessible name.
function setIconLabel(el, text) {
  if (!el) return;
  el.title = text;
  el.setAttribute('aria-label', text);
}

// Update all UI text elements with translations
function updateUITranslations() {
  // Auth screen
  document.querySelector('.auth-container h1').textContent = t('auth.app_name');
  document.querySelector('.auth-container .subtitle').textContent = t('auth.subtitle');

  // Login form
  document.querySelector('#login-form h2').textContent = t('auth.login_title');
  document.querySelector('#login-username').placeholder = t('auth.username_placeholder');
  document.querySelector('#login-password').placeholder = t('auth.password_placeholder');
  document.querySelector('#login-form button[data-action="login"]').textContent = t('auth.login_button');
  const rememberText = document.getElementById('login-remember-text');
  if (rememberText) rememberText.textContent = t('auth.remember_me');
  document.querySelector('#login-form .auth-switch').innerHTML =
    `${t('auth.new_user')} <a href="#" data-action="showRegister">${t('auth.register_link')}</a>`;
  document.querySelector('#forgot-password-link a').textContent = t('auth.forgot_password_link');

  // Register form
  document.querySelector('#register-form h2').textContent = t('auth.register_title');
  document.querySelector('#register-username').placeholder = t('auth.username_register_placeholder');
  document.querySelector('#register-email').placeholder = t('auth.email_placeholder');
  document.querySelector('#register-password').placeholder = t('auth.password_placeholder');
  document.querySelector('#register-password-confirm').placeholder = t('auth.confirm_password_placeholder');

  const passwordReqs = document.querySelectorAll('.password-requirements');
  passwordReqs.forEach(reqDiv => {
    const p = reqDiv.querySelector('p:first-child');
    if (p) p.textContent = t('auth.password_requirements');
    const lis = reqDiv.querySelectorAll('li');
    if (lis.length >= 1) {
      lis[0].textContent = t('auth.password_req_length');
    }
    const tip = reqDiv.querySelector('.tip');
    if (tip) tip.innerHTML = t('auth.password_tip');
  });

  document.querySelector('#register-form button[data-action="register"]').textContent = t('auth.register_button');
  document.querySelector('#register-form .auth-switch').innerHTML =
    `${t('auth.already_have_account')} <a href="#" data-action="showLogin">${t('auth.login_link')}</a>`;

  // Forgot password form
  document.querySelector('#forgot-password-form h2').textContent = t('auth.forgot_password_title');
  document.querySelector('#forgot-password-form .help-text').textContent = t('auth.forgot_password_help');
  document.querySelector('#forgot-password-input').placeholder = t('auth.username_or_email_placeholder');
  document.querySelector('#forgot-password-form button[data-action="requestPasswordReset"]').textContent = t('auth.send_reset_link_button');
  document.querySelector('#forgot-password-form .auth-switch a').textContent = t('auth.back_to_login');

  // Reset password form
  document.querySelector('#reset-password-form h2').textContent = t('auth.reset_password_title');
  document.querySelector('#reset-password-form .help-text').textContent = t('auth.reset_password_help');
  document.querySelector('#reset-password-new').placeholder = t('auth.new_password_placeholder');
  document.querySelector('#reset-password-confirm').placeholder = t('auth.confirm_new_password_placeholder');
  document.querySelector('#reset-password-form button[data-action="resetPassword"]').textContent = t('auth.reset_password_button');
  document.querySelector('#reset-password-form .auth-switch a').textContent = t('auth.back_to_login');

  // Header
  document.querySelector('header h1').textContent = t('auth.app_name');
  document.querySelector('#search-input').placeholder = t('header.search_placeholder');
  document.querySelector('#shared-toggle-text').textContent = showingShared ? t('header.hide_shared') : t('header.show_shared');
  document.querySelector('#archive-toggle-text').textContent = showingArchived ? t('header.hide_archive') : t('header.show_archive');
  document.querySelector('header button[data-action="logout"]').textContent = t('header.logout_button');

  // New note form
  document.querySelector('#new-note-title').placeholder = t('notes.title_placeholder');
  document.querySelector('#new-note-content').placeholder = t('notes.content_placeholder');
  document.querySelector('#checklist-container button').textContent = t('notes.add_checklist_item');
  setIconLabel(document.querySelector('#new-note-form button.btn-icon[title]'), t('notes.add_image_title'));
  setIconLabel(document.querySelector('#new-note-form button[data-action="toggleChecklist"]'), t('notes.checklist_title'));
  setIconLabel(document.querySelector('#new-note-form .color-picker button'), t('notes.color_title'));
  document.querySelector('#new-note-form button.btn-primary').textContent = t('notes.save_button');

  // Section labels
  document.querySelector('#pinned-section .section-label').textContent = t('notes.pinned_label');
  document.querySelector('#other-label').textContent = t('notes.other_label');

  // Edit modal
  document.querySelector('#edit-note-title').placeholder = t('notes.title_placeholder');
  document.querySelector('#edit-note-content').placeholder = t('notes.content_placeholder');
  document.querySelector('#edit-checklist-container button').textContent = t('notes.add_checklist_item');
  setIconLabel(document.querySelector('#edit-modal button.btn-icon[title]'), t('notes.add_image_title'));
  setIconLabel(document.querySelector('#edit-modal button[data-action="toggleEditChecklist"]'), t('notes.checklist_title'));
  setIconLabel(document.querySelector('#edit-modal .color-picker button'), t('notes.color_title'));
  setIconLabel(document.querySelector('#share-note-btn'), t('notes.share_title'));
  setIconLabel(document.querySelector('#pin-note-btn'), t('notes.pin_title'));
  setIconLabel(document.querySelector('#archive-note-btn'), t('notes.archive_title'));
  setIconLabel(document.querySelector('#delete-note-btn'), t('notes.delete_title'));
  setIconLabel(document.querySelector('#dismiss-share-btn'), t('share.dismiss_title'));
  document.querySelector('#update-note-btn').textContent = t('notes.update_button');

  // Import modal
  document.querySelector('#import-modal h2').textContent = t('import.title');
  document.querySelector('#import-instructions h3').textContent = t('import.instructions_title');
  const importSteps = document.querySelectorAll('#import-instructions ol li');
  if (importSteps.length >= 5) {
    importSteps[0].innerHTML = `${t('import.step1')} <a href="https://takeout.google.com/" target="_blank" rel="noopener">Google Takeout</a>`;
    importSteps[1].textContent = t('import.step2');
    importSteps[2].textContent = t('import.step3');
    importSteps[3].textContent = t('import.step4');
    importSteps[4].textContent = t('import.step5');
  }
  const backupHint = document.getElementById('import-backup-hint');
  if (backupHint) {
    backupHint.textContent = t('import.backup_hint');
  }
  document.querySelector('#import-modal button.btn-primary:not(#import-button)').textContent = t('import.select_file_button');
  document.querySelector('#import-modal button.btn-secondary').textContent = t('import.close_button');
  document.querySelector('#import-button').textContent = t('import.import_button');

  // Profile modal
  document.querySelector('#profile-modal h2').textContent = t('profile.title');
  document.querySelectorAll('#profile-modal .settings-label')[0].textContent = t('profile.select_avatar_color');
  document.querySelectorAll('#profile-modal .settings-label')[1].textContent = t('profile.select_background');

  // Background theme labels
  const themeLabels = document.querySelectorAll('.theme-label');
  const themeKeys = ['default', 'beige', 'blue', 'green', 'lavender', 'dark'];
  themeLabels.forEach((label, index) => {
    if (index < themeKeys.length) {
      label.textContent = t(`profile.theme_${themeKeys[index]}`);
    }
  });

  document.querySelector('#show-created-date-toggle + span').textContent = t('profile.show_created_date');

  // Change password section
  const changePasswordSection = document.querySelector('#change-password-form').parentElement;
  const changePasswordHeading = changePasswordSection.querySelector('h3.settings-heading');
  if (changePasswordHeading) {
    changePasswordHeading.textContent = t('profile.change_password_title');
  }
  document.querySelector('#current-password').placeholder = t('profile.current_password_placeholder');
  document.querySelector('#new-password').placeholder = t('profile.new_password_placeholder');
  document.querySelector('#confirm-new-password').placeholder = t('profile.confirm_new_password_placeholder');
  document.querySelector('button[data-action="changePassword"]').textContent = t('profile.change_password_button');

  // Data and backup section
  const settingsHeadings = document.querySelectorAll('#profile-modal .settings-heading');
  // Find the "Data och backup" heading (it should be the last one or the one after language selector)
  if (settingsHeadings.length >= 2) {
    settingsHeadings[settingsHeadings.length - 1].textContent = t('profile.data_backup_title');
  }
  // Import/Export buttons already have emojis in HTML, just update text
  const importBtn = document.querySelector('button[data-action="openImportModal"]');
  if (importBtn) {
    importBtn.textContent = t('profile.import_from_keep');
  }
  const exportBtn = document.querySelector('button[data-action="exportBackup"]');
  if (exportBtn) {
    exportBtn.textContent = t('profile.export_backup');
  }
  // Profile modal now only has X button in top-right corner (no footer close button)

  // Share modal
  document.querySelector('#share-modal h2').textContent = t('share.title');
  const shareHeadings = document.querySelectorAll('#share-modal .settings-heading');
  if (shareHeadings.length >= 2) {
    shareHeadings[0].textContent = t('share.share_with_member');
    shareHeadings[1].textContent = t('share.currently_shared_with');
  }
  document.querySelector('#share-modal button.btn-secondary').textContent = t('share.close_button');

  // Footer
  document.querySelector('.app-footer p').innerHTML = `${t('footer.version')} v${APP_VERSION} | <a href="https://github.com/cgillinger/keep" target="_blank" rel="noopener">GitHub</a> | ${t('footer.license')}`;

  // Attribution
  const attributionText = document.getElementById('icon-attribution-text');
  if (attributionText) {
    attributionText.textContent = t('attribution.icon_credit');
  }

  // Accessible names for controls without visible text
  document.querySelector('#search-input').setAttribute('aria-label', t('header.search_placeholder'));
  document.getElementById('mobile-menu-btn').setAttribute('aria-label', t('header.menu'));
  document.getElementById('user-profile-pic').setAttribute('aria-label', t('profile.title'));
  document.querySelectorAll('.password-toggle-btn').forEach(btn => btn.setAttribute('aria-label', t('auth.show_password')));
  document.querySelectorAll('.modal-close-btn, .close-image-modal').forEach(btn => btn.setAttribute('aria-label', t('import.close_button')));
  document.getElementById('image-modal').setAttribute('aria-label', t('notes.image_alt'));

  // Update meta tags
  updateMetaTags();
}

// Change language and update UI
async function changeLanguage(locale) {
  const success = await loadTranslations(locale);
  if (success) {
    updateUITranslations();
    renderNotes(); // Re-render notes with new language
  }
}

// State
let currentUser = null;
let notes = [];
let currentEditingNote = null;
let originalEditState = null; // payloadKey() of what the server holds for the open note; differs from the editor = unsaved changes
// The server version the editor is synced with: { state, version }. Base for
// the three-way merge when someone else saves the note (see LIVE CO-EDITING).
let editBase = null;
let editingColor = null; // Colour chosen in the edit modal; only written to the note on save
let snapshotLocked = false; // Prevent false-positive dirty detection during initialization
let selectedColor = '#ffffff';
let isChecklistMode = false;
let showingArchived = false;
let showingShared = false;
let ws = null;
let csrfToken = null;
let newNoteImages = []; // Filenames of images uploaded for new note
let editNoteImages = []; // Filenames of images for editing note
// Images the user has marked for removal in the editor but not yet saved. Kept
// separate (instead of splicing immediately) so a mis-tap on the ✕ can be undone
// before saving; on save these are excluded and the server moves them to trash.
let newNoteRemovedImages = [];
let editNoteRemovedImages = [];
let maxImagesPerNote = 30; // Fallback om servern ej returnerar värdet
let showCreatedDate = localStorage.getItem('showCreatedDate') === 'true'; // User preference for showing created date

// ===== NOTES CACHE & PAGINATION =====
const PAGE_SIZE = 20; // Notes per page (matches server DEFAULT_PAGE_SIZE)
const notesCache = {
  all: { notes: [], hasMore: true, total: 0 },
  archived: { notes: [], hasMore: true, total: 0 },
  shared: { notes: [], hasMore: true, total: 0 },
  timestamp: {}
};
const CACHE_TTL = 90000; // Cache valid for 90 seconds (WebSocket invalidates on changes)
// Every non-append loadNotes() takes a sequence number; only the newest one may
// apply its result (a view switch / search / WS refresh supersedes older calls
// instead of being dropped). isLoadingNotes is true while the newest one runs;
// isLoadingMore guards the infinite-scroll append so those never run in parallel.
let notesLoadSeq = 0;
let isLoadingNotes = false;
let isLoadingMore = false;
// In-flight guards so a slow NAS round-trip can't be double-submitted into
// duplicate writes when an impatient user clicks again.
let isSavingNote = false;
let isUpdatingNote = false;
let isDeletingNote = false;
let isPinningNote = false;
let isArchivingNote = false;
let hasMoreNotes = true; // Whether there are more notes to load
let scrollObserver = null; // Intersection Observer for infinite scroll

// ===== COLOR THEME MAPPING =====
// Maps light note colors to dark mode equivalents (following WCAG accessibility guidelines)
function getThemeAwareColor(lightColor) {
  // Check if dark mode is active
  const isDarkMode = document.body.classList.contains('theme-dark');

  if (!isDarkMode) {
    return lightColor; // Return original color in light mode
  }

  // Dark mode color mapping (matches base.css dark theme variables)
  const darkModeColors = {
    '#ffffff': '#303134',   // white → dark gray
    '#f28b82': '#8c2f24',   // red → dark red
    '#fbbc04': '#996600',   // orange → dark orange
    '#fff475': '#7f6f0a',   // yellow → dark yellow
    '#ccff90': '#345920',   // green → dark green
    '#a7ffeb': '#0e5454',   // teal → dark teal
    '#cbf0f8': '#1e4a52',   // cyan → dark cyan
    '#aecbfa': '#1e3a5f',   // blue → dark blue
    '#d7aefb': '#42275e',   // purple → dark purple
    '#fdcfe8': '#5b2245',   // pink → dark pink
    '#e6c9a8': '#442f19',   // brown → dark brown
    '#e8eaed': '#3c3f43'    // gray → dark gray
  };

  return darkModeColors[lightColor] || lightColor;
}

// ===== EVENT DELEGATION (no inline handlers) =====
// All clicks/changes are wired through data-action / data-change / data-input
// attributes and these document-level listeners, so the Content-Security-Policy
// can forbid inline script entirely (no 'unsafe-inline' for script-src-attr).
// Walking up from the click target, the first element with data-action wins;
// an element with data-stop on the way ends the walk (replaces the old
// `event.stopPropagation()` handlers on modal bodies and image strips).
const CLICK_ACTIONS = {
  login: () => login(),
  register: () => register(),
  logout: () => logout(),
  showLogin: () => showAuthForm('login-form'),
  showRegister: () => showAuthForm('register-form'),
  showForgotPassword: () => showAuthForm('forgot-password-form'),
  requestPasswordReset: () => requestPasswordReset(),
  resetPassword: () => resetPassword(),
  togglePasswordVisibility: (el) => togglePasswordVisibility(el.dataset.arg),
  toggleMobileMenu: () => toggleMobileMenu(),
  toggleShared: () => toggleShared(),
  toggleArchived: () => toggleArchived(),
  openProfileModal: () => openProfileModal(),
  closeProfileModal: (el, e) => closeProfileModal(el.classList.contains('modal') ? e : undefined),
  addChecklistItem: () => addChecklistItem('new'),
  addEditChecklistItem: () => addChecklistItem('edit'),
  removeChecklistItem: (el) => removeChecklistItem(el),
  removeEditChecklistItem: (el) => removeChecklistItem(el),
  clickInput: (el) => document.getElementById(el.dataset.arg).click(),
  toggleChecklist: () => toggleChecklist('new'),
  toggleEditChecklist: () => toggleChecklist('edit'),
  saveNote: () => saveNote(),
  updateNote: () => updateNote(),
  deleteNote: () => deleteNote(),
  dismissShare: () => dismissShare(),
  togglePinNote: () => togglePinNote(),
  toggleArchiveNote: () => toggleArchiveNote(),
  openShareModal: () => openShareModal(),
  closeShareModal: (el, e) => closeShareModal(e),
  cancelShareModal: () => cancelShareModal(),
  saveShares: () => saveShares(),
  openEditModal: (el) => openEditModal(parseInt(el.dataset.arg, 10)),
  closeEditModal: (el, e) => closeEditModal(el.classList.contains('modal') ? e : undefined),
  closeUnsavedChangesDialog: () => closeUnsavedChangesDialog(),
  discardChangesAndClose: () => discardChangesAndClose(),
  openImportModal: () => openImportModal(),
  closeImportModal: (el, e) => closeImportModal(el.classList.contains('modal') ? e : undefined),
  startImport: () => startImport(),
  exportBackup: () => exportBackup(),
  changePassword: () => changePassword(),
  selectAvatarColor: (el) => selectAvatarColor(el.dataset.arg),
  selectBackgroundTheme: (el) => selectBackgroundTheme(el.dataset.arg),
  openImageModal: (el) => {
    const holder = el.closest('[data-images]');
    openImageModal(el.dataset.arg, holder ? JSON.parse(holder.dataset.images) : []);
  },
  closeImageModal: () => closeImageModal(),
  navigateImage: (el) => navigateImage(parseInt(el.dataset.arg, 10)),
  removeImage: (el) => removeImage(el.dataset.container, parseInt(el.dataset.index, 10)),
  restoreImageRemoval: (el) => restoreImageRemoval(el.dataset.container, parseInt(el.dataset.index, 10))
};

const CHANGE_ACTIONS = {
  handleNewNoteImageSelect: () => handleNewNoteImageSelect(),
  handleEditNoteImageSelect: () => handleEditNoteImageSelect(),
  handleImportFile: () => handleImportFile(),
  toggleShowCreatedDate: () => toggleShowCreatedDate(),
  changeLanguage: (el) => changeLanguage(el.value)
};

const INPUT_ACTIONS = {
  searchNotes: () => searchNotes()
};

function runClickAction(el, e) {
  const handler = CLICK_ACTIONS[el.dataset.action];
  if (!handler) { console.warn('Unknown data-action:', el.dataset.action); return; }
  if (el.tagName === 'A') e.preventDefault();
  handler(el, e);
}

document.addEventListener('click', (e) => {
  let el = e.target;
  while (el && el !== document) {
    if (el.dataset) {
      if (el.dataset.action !== undefined) {
        runClickAction(el, e);
        return;
      }
      if (el.dataset.stop !== undefined) return;
    }
    el = el.parentElement;
  }
});

// Keyboard activation for clickable non-button elements (note cards, avatar,
// images: role="button" tabindex="0"). Native buttons, links and form fields
// already handle Enter/Space themselves, and the key must be pressed on the
// element itself, so typing inside a field within a card never triggers it.
const NATIVE_INTERACTIVE = new Set(['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT']);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  if (e.isComposing || e.defaultPrevented) return;
  const el = e.target;
  if (!el || !el.dataset || el.dataset.action === undefined) return;
  if (NATIVE_INTERACTIVE.has(el.tagName) || el.isContentEditable) return;
  e.preventDefault(); // Space would otherwise scroll the page
  runClickAction(el, e);
});

document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (!el) return;
  const handler = CHANGE_ACTIONS[el.dataset.change];
  if (handler) handler(el, e);
});

document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-input]');
  if (!el) return;
  const handler = INPUT_ACTIONS[el.dataset.input];
  if (handler) handler(el, e);
});

// ===== INITIALIZATION =====
window.addEventListener('DOMContentLoaded', async () => {
  // Stamp the footer version from the single source of truth so it never goes stale.
  const versionEl = document.getElementById('app-version');
  if (versionEl) versionEl.textContent = `v${APP_VERSION}`;

  // Translations, the CSRF token and GET /api/me (which only needs the session
  // cookie) all start at once. checkAuth waits for the translations before it
  // reveals a screen, so the splash is swapped exactly once, already translated.
  const i18nReady = loadTranslations(currentLocale)
    .then(updateUITranslations)
    .catch(error => console.error('Failed to apply translations:', error));

  checkForResetToken();

  await Promise.all([i18nReady, fetchCSRFToken(), checkAuth(i18nReady)]);

  setupColorPickers();
  setupLiveEditing();
  setupDialogFocus();

  // Paste-to-upload: images pasted from the clipboard land in the note
  // that has focus (new-note form or the edit modal).
  document.getElementById('new-note-form')
    .addEventListener('paste', (e) => handleNotePaste(e, 'new'));
  document.getElementById('modal-content')
    .addEventListener('paste', (e) => handleNotePaste(e, 'edit'));

  // Non-critical: only toggles the login screen's "forgot password" link.
  // Fire-and-forget after the UI is shown so it never blocks first paint.
  checkEmailConfig();
});

// ===== CSRF TOKEN =====
function getCSRFHeaders() {
  return csrfToken ? { 'CSRF-Token': csrfToken } : {};
}

async function fetchCSRFToken() {
  try {
    const response = await apiFetch('/api/csrf-token');
    if (response.ok) {
      const data = await response.json();
      csrfToken = data.csrfToken;
    }
  } catch (error) {
    console.error('Failed to fetch CSRF token:', error);
  }
}

// ===== API FETCH WRAPPER =====
// Global fetch wrapper that always includes credentials for session cookies
async function apiFetch(url, options = {}) {
  const { headers: callerHeaders, body, ...rest } = options;
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  const send = () => {
    // Caller headers are merged in (never replace the defaults). FormData must
    // not get a Content-Type: the browser adds the multipart boundary itself.
    const headers = {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...getCSRFHeaders(),
      ...(callerHeaders || {})
    };
    const init = { credentials: 'include', ...rest, headers };
    if (body !== undefined) {
      init.body = (body && typeof body === 'object' && !isFormData) ? JSON.stringify(body) : body;
    }
    return fetch(url, init);
  };

  const response = await send();

  // A 403 may mean the CSRF token expired: fetch a fresh one and retry once.
  // If it was a real permission error the retry fails the same way and the
  // caller still gets that response (with its own error message).
  if (response.status === 403 && url !== '/api/csrf-token') {
    await fetchCSRFToken();
    return send();
  }
  return response;
}

// ===== AUTH FUNCTIONS =====
async function checkAuth(i18nReady = Promise.resolve()) {
  let user = null;
  try {
    const response = await apiFetch('/api/me');
    if (response.ok) user = await response.json();
  } catch (error) {
    // treated as signed out below
  }

  // /api/me and the translation file load in parallel; whichever screen wins,
  // it is only revealed once the UI text is translated (no flash of Swedish).
  await i18nReady;

  try {
    if (user) {
      enterApp(user);
      // Pre-fetch archived notes in background for faster switching
      setTimeout(prefetchArchivedNotes, 2000);
      return;
    }
  } catch (error) {
    console.error('Failed to enter app:', error);
  }
  currentUser = null; // Clear user on auth failure
  showAuthScreen();
}

// Remove the startup splash once the real screen (app or login) is ready.
function hideLoadingSplash() {
  const splash = document.getElementById('loading-splash');
  if (splash) splash.style.display = 'none';
}

function showAuthScreen() {
  hideLoadingSplash();
  document.getElementById('auth-screen').style.display = 'flex';
  document.getElementById('app').style.display = 'none';
}

function showApp() {
  hideLoadingSplash();
  document.getElementById('auth-screen').style.display = 'none';
  document.getElementById('app').style.display = 'block';
  document.getElementById('user-info').textContent = currentUser.username;
}

const AUTH_FORM_IDS = ['login-form', 'register-form', 'forgot-password-form', 'reset-password-form'];

// Show exactly one of the auth forms and clear any previous message.
function showAuthForm(formId) {
  AUTH_FORM_IDS.forEach(id => {
    document.getElementById(id).style.display = id === formId ? 'block' : 'none';
  });
  document.getElementById('auth-error').textContent = '';
  document.getElementById('auth-success').style.display = 'none';
}

// Enter the app after a successful checkAuth / login / register.
function enterApp(user) {
  currentUser = user;
  maxImagesPerNote = user.maxImages || 30;
  showApp();
  loadNotes();
  connectWebSocket();
  updateProfilePicture();
  applyBackgroundTheme(user.backgroundTheme || 'default');
}

async function login() {
  const username = document.getElementById('login-username').value;
  const password = document.getElementById('login-password').value;
  const rememberEl = document.getElementById('login-remember');
  const rememberMe = rememberEl ? rememberEl.checked : false;

  if (!username || !password) {
    showAuthError(t('auth.fill_credentials'));
    return;
  }

  try {
    const response = await apiFetch('/api/login', {
      method: 'POST',
      body: { username, password, rememberMe }
    });

    const data = await response.json();

    if (response.ok) {
      // Clear password field for security
      document.getElementById('login-password').value = '';

      enterApp(data);

      // Show success message after transition
      showAuthSuccess(t('messages.login_success'));
    } else {
      showAuthError(data.error || t('messages.login_failed'));
      // Refresh CSRF token on auth failure
      await fetchCSRFToken();
    }
  } catch (error) {
    console.error('[LOGIN] Error:', error);
    showAuthError(t('messages.network_error'));
  }
}

async function register() {
  const username = document.getElementById('register-username').value;
  const email = document.getElementById('register-email').value;
  const password = document.getElementById('register-password').value;
  const confirmPassword = document.getElementById('register-password-confirm').value;

  if (!username || !password || !confirmPassword) {
    showAuthError(t('auth.fill_credentials'));
    return;
  }

  if (password !== confirmPassword) {
    showAuthError(t('auth.passwords_mismatch'));
    return;
  }

  // Client-side validation matching server requirements
  if (password.length < 5) {
    showAuthError(t('auth.password_min_12'));
    return;
  }

  try {
    const response = await apiFetch('/api/register', {
      method: 'POST',
      body: { username, password, email: email || null }
    });

    const data = await response.json();

    if (response.ok) {
      // Clear form fields
      document.getElementById('register-username').value = '';
      document.getElementById('register-email').value = '';
      document.getElementById('register-password').value = '';
      document.getElementById('register-password-confirm').value = '';

      enterApp(data);

      // Show success message after transition
      showAuthSuccess(t('messages.register_success'));
    } else {
      showAuthError(data.error || t('messages.register_failed'));
      // Refresh CSRF token on auth failure
      await fetchCSRFToken();
    }
  } catch (error) {
    showAuthError(t('messages.network_error'));
  }
}

async function logout() {
  await apiFetch('/api/logout', {
    method: 'POST'
  });
  resetClientState();
  showAuthForm('login-form');
  showAuthScreen();
}

// Drop everything that belongs to the signed-out user so the next login (maybe
// a different account) starts from a clean slate: caches, rendered notes, view
// flags, search, open modals/dialogs and the WebSocket (incl. a pending reconnect).
function resetClientState() {
  authEpoch++; // makes any in-flight loadNotes() discard its result
  currentUser = null;
  if (wsReconnectTimer) { clearTimeout(wsReconnectTimer); wsReconnectTimer = null; }
  if (ws) { ws.close(); ws = null; }
  wsReconnectDelay = 2000;
  wsHasConnectedBefore = false;

  invalidateNotesCache();
  notes = [];
  hasMoreNotes = true;
  notesLoadSeq++;
  isLoadingNotes = false;
  isLoadingMore = false;
  if (scrollObserver) { scrollObserver.disconnect(); scrollObserver = null; }

  // Notes grids, pinned section
  ['notes-grid', 'pinned-notes-grid'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });
  const pinnedSection = document.getElementById('pinned-section');
  if (pinnedSection) pinnedSection.style.display = 'none';
  const otherLabel = document.getElementById('other-label');
  if (otherLabel) otherLabel.style.display = 'none';

  // View flags and their toggle labels
  showingArchived = false;
  showingShared = false;
  const archiveText = document.getElementById('archive-toggle-text');
  if (archiveText) archiveText.textContent = t('header.show_archive');
  const sharedText = document.getElementById('shared-toggle-text');
  if (sharedText) sharedText.textContent = t('header.show_shared');

  // Search
  clearTimeout(searchTimeout);
  lastSearchQuery = '';
  const searchInput = document.getElementById('search-input');
  if (searchInput) searchInput.value = '';

  // New-note form and editor state
  currentEditingNote = null;
  originalEditState = null;
  editingColor = null;
  snapshotLocked = false;
  resetLiveEditState();
  selectedColor = '#ffffff';
  isChecklistMode = false;
  newNoteImages = [];
  newNoteRemovedImages = [];
  editNoteImages = [];
  editNoteRemovedImages = [];
  const resetField = (id, fn) => { const el = document.getElementById(id); if (el) fn(el); };
  resetField('new-note-title', el => { el.value = ''; });
  resetField('new-note-content', el => { el.value = ''; });
  resetField('checklist-container', el => { el.style.display = 'none'; });
  resetField('images-container', el => { el.style.display = 'none'; });
  resetField('images-preview', el => { el.innerHTML = ''; });
  resetField('checklist-items', el => { el.innerHTML = ''; });

  // Modals and dialogs
  ['edit-modal', 'import-modal', 'profile-modal', 'share-modal', 'image-modal'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.remove('active');
  });
  document.getElementById('image-modal')?.classList.remove('has-nav');
  document.body.style.overflow = '';
  document.getElementById('unsaved-changes-dialog')?.remove();
  resetShareModalState();
  selectedImportFile = null;
  imageModalImages = [];
  imageModalIndex = 0;
}

function showAuthError(message) {
  const errorElement = document.getElementById('auth-error');
  errorElement.textContent = message;
  document.getElementById('auth-success').style.display = 'none';

  // Add error styling to input fields
  const visibleForms = ['login-form', 'register-form', 'forgot-password-form', 'reset-password-form'];
  let visibleForm = null;
  for (const formId of visibleForms) {
    if (document.getElementById(formId).style.display !== 'none') {
      visibleForm = formId;
      break;
    }
  }

  if (visibleForm) {
    const inputs = document.querySelectorAll(`#${visibleForm} input`);
    inputs.forEach(input => {
      input.style.borderColor = '#d93025';
      input.style.backgroundColor = '#fef7f7';
    });

    // Remove error styling when user starts typing
    inputs.forEach(input => {
      input.addEventListener('input', function clearError() {
        input.style.borderColor = '';
        input.style.backgroundColor = '';
        input.removeEventListener('input', clearError);
      }, { once: true });
    });
  }
}

function showAuthSuccess(message) {
  const successElement = document.getElementById('auth-success');
  successElement.textContent = message;
  successElement.style.display = 'block';
  document.getElementById('auth-error').textContent = '';
}

// ===== PASSWORD RESET =====

// Check if email is configured on the server
async function checkEmailConfig() {
  try {
    const response = await apiFetch('/api/password-reset/check-config');
    const data = await response.json();

    // Show/hide "Forgot password" link based on email configuration
    const forgotPasswordLink = document.getElementById('forgot-password-link');
    if (data.emailConfigured) {
      forgotPasswordLink.style.display = 'block';
    } else {
      forgotPasswordLink.style.display = 'none';
    }
  } catch (error) {
    console.error('Failed to check email configuration:', error);
    // Hide forgot password link on error (graceful fallback)
    document.getElementById('forgot-password-link').style.display = 'none';
  }
}

// Check if there's a reset token in the URL
function checkForResetToken() {
  const urlParams = new URLSearchParams(window.location.search);
  const resetToken = urlParams.get('reset_token');

  if (resetToken) {
    // Store token and show reset password form
    sessionStorage.setItem('resetToken', resetToken);
    showAuthForm('reset-password-form');

    // Clean up URL
    window.history.replaceState({}, document.title, window.location.pathname);
  }
}

// Request password reset
async function requestPasswordReset() {
  const usernameOrEmail = document.getElementById('forgot-password-input').value;

  if (!usernameOrEmail || !usernameOrEmail.trim()) {
    showAuthError(t('auth.enter_username_or_email'));
    return;
  }

  // Immediate feedback + guard against double-submits (avoids sending
  // several reset mails when the request takes a moment).
  const btn = document.querySelector('#forgot-password-form button[data-action="requestPasswordReset"]');
  const originalLabel = btn ? btn.textContent : null;
  if (btn) {
    btn.disabled = true;
    btn.textContent = t('auth.sending_reset_link');
  }
  showAuthSuccess(t('auth.sending_reset_link'));

  try {
    const response = await apiFetch('/api/password-reset/request', {
      method: 'POST',
      body: JSON.stringify({ usernameOrEmail: usernameOrEmail.trim() })
    });

    const data = await response.json();

    if (response.ok) {
      showAuthSuccess(data.message);
      // Clear input
      document.getElementById('forgot-password-input').value = '';
    } else if (response.status === 503 && data.emailNotConfigured) {
      showAuthError(t('auth.email_not_configured'));
    } else {
      showAuthError(data.error || t('messages.error'));
    }

    // Refresh CSRF token
    await fetchCSRFToken();
  } catch (error) {
    showAuthError(t('auth.network_error_check'));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalLabel;
    }
  }
}

// Reset password with token
async function resetPassword() {
  const token = sessionStorage.getItem('resetToken');
  const newPassword = document.getElementById('reset-password-new').value;
  const confirmPassword = document.getElementById('reset-password-confirm').value;

  if (!token) {
    showAuthError(t('auth.invalid_reset_link'));
    return;
  }

  if (!newPassword || !confirmPassword) {
    showAuthError(t('auth.fill_both_fields'));
    return;
  }

  if (newPassword !== confirmPassword) {
    showAuthError(t('auth.passwords_mismatch'));
    return;
  }

  // Client-side validation matching server requirements
  if (newPassword.length < 5) {
    showAuthError(t('auth.password_min_12'));
    return;
  }

  const rpBtn = document.querySelector('#reset-password-form button[data-action="resetPassword"]');
  setBtnBusy(rpBtn, t('auth.resetting'));

  try {
    const response = await apiFetch('/api/password-reset/verify', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword })
    });

    const data = await response.json();

    if (response.ok) {
      // Clear token
      sessionStorage.removeItem('resetToken');

      // Show success and redirect to login
      showAuthSuccess(data.message);

      // Clear form
      document.getElementById('reset-password-new').value = '';
      document.getElementById('reset-password-confirm').value = '';

      // Redirect to login after 2 seconds
      setTimeout(() => {
        showAuthForm('login-form');
      }, 2000);
    } else {
      showAuthError(data.error || t('messages.password_reset_failed'));
    }

    // Refresh CSRF token
    await fetchCSRFToken();
  } catch (error) {
    showAuthError(t('auth.network_error_check'));
  } finally {
    clearBtnBusy(rpBtn);
  }
}

// ===== WEBSOCKET =====
let wsReconnectDelay = 2000; // grows up to 30 s between attempts
let wsReconnectTimer = null;
let authEpoch = 0; // bumped on logout; stale async loads compare against it
let wsHasConnectedBefore = false;
function connectWebSocket() {
  // Never keep two connections: cancel a pending reconnect and replace any
  // socket that is open or still connecting. Handlers of a replaced socket
  // check `socket !== ws` and bail out, so its close can't trigger a reconnect.
  if (wsReconnectTimer) { clearTimeout(wsReconnectTimer); wsReconnectTimer = null; }
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    const old = ws;
    ws = null;
    old.close();
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(`${protocol}//${window.location.host}`);
  ws = socket;

  socket.onopen = () => {
    if (socket !== ws) return;
    console.log('WebSocket connected');
    wsReconnectDelay = 2000;
    if (wsHasConnectedBefore) {
      // We may have missed broadcasts while disconnected: refetch quietly.
      invalidateNotesCache();
      Promise.resolve(loadNotes({ forceRefresh: true, showLoading: false })).then(() => {
        // An open editor missed them too: merge in what the fresh list holds.
        const fresh = currentEditingNote && notes.find(n => n.id === currentEditingNote.id);
        if (fresh) receiveRemoteForEditor(fresh);
      }).catch(() => {});
    }
    wsHasConnectedBefore = true;
    // The server may have been upgraded while we were away (every deploy drops the socket).
    checkForNewBuild();
    // Presence is per socket, so a new socket has to announce the open note again.
    if (currentEditingNote) sendPresence(currentEditingNote.id);
    // A save that failed while offline can go through now.
    liveRetryDelay = 0;
    scheduleLiveSave();
  };

  socket.onmessage = (event) => {
    if (socket !== ws) return;
    try {
      const data = JSON.parse(event.data);

      if (data.type === 'note_created' || data.type === 'note_updated') {
        const incoming = data.note;
        // The note is open in the editor: merge the change into what is being typed.
        if (currentEditingNote && incoming.id === currentEditingNote.id) receiveRemoteForEditor(incoming);
        const existingIndex = notes.findIndex(n => n.id === incoming.id);
        // Drop notes that don't belong in the current view (e.g. the owner
        // archived a shared note in another session, or an own note arrives
        // while the "shared" view is open).
        if (!noteBelongsInCurrentView(incoming)) {
          notes = notes.filter(n => n.id !== incoming.id);
          removeSingleNote(incoming.id);
          syncCurrentViewCache();
          return;
        }
        // A foreign note we don't hold yet lacks the derived fields (owner,
        // permission, isShared) the broadcast row doesn't carry: refetch
        // instead of inserting a half-formed card.
        if (existingIndex < 0 && currentUser && incoming.user_id !== undefined && incoming.user_id !== currentUser.id) {
          if (data.type === 'note_created') loadNotes({ forceRefresh: true, showLoading: false });
          return;
        }
        let merged;
        if (existingIndex >= 0) {
          // MERGE rather than replace: broadcasts send raw DB rows without the
          // derived relationship fields (isShared, permission, owner_username,
          // owner_avatar_color, share_count). Replacing would make a recipient's
          // shared note look like their own (wrong buttons) and drop the owner's
          // "shared with N" badge. Spreading the existing note first preserves them.
          merged = { ...notes[existingIndex], ...incoming };
          // Pin is per-user for shared notes: the owner's broadcast carries
          // their own is_pinned, which must not clobber our per-user pin.
          if (notes[existingIndex].isShared) {
            merged.is_pinned = notes[existingIndex].is_pinned;
          }
          notes[existingIndex] = merged;
        } else {
          merged = incoming;
          notes.unshift(merged);
        }
        // During a search the list only holds matches: drop what no longer matches
        if (!noteMatchesSearch(merged)) {
          notes = notes.filter(n => n.id !== merged.id);
          removeSingleNote(merged.id);
          syncCurrentViewCache();
          return;
        }
        // Use incremental update for better performance
        updateSingleNote(merged);
        syncCurrentViewCache();
      } else if (data.type === 'note_pinned') {
        // Our own pin toggled from another tab/device (pins are per-user).
        const idx = notes.findIndex(n => n.id === data.noteId);
        if (idx >= 0) {
          applyLocalNoteChange({ ...notes[idx], is_pinned: data.is_pinned });
          if (currentEditingNote && currentEditingNote.id === data.noteId) {
            currentEditingNote.is_pinned = data.is_pinned;
            const pinBtn = document.getElementById('pin-note-btn');
            if (pinBtn) pinBtn.textContent = data.is_pinned ? '📍' : '📌';
          }
        }
      } else if (data.type === 'note_presence') {
        if (currentEditingNote && data.noteId === currentEditingNote.id) renderPresence(data.users);
      } else if (data.type === 'note_deleted' || data.type === 'note_unshared') {
        applyLocalNoteRemoval(data.noteId);
      } else if (data.type === 'note_shared') {
        // A note was shared with us. It shows up in both the default and the
        // "shared" views, so refresh whenever we're not in the archived view.
        // The cached lists are stale now, so bypass them.
        showToast(t('share.new_share_notification'), 'info');
        invalidateNotesCache();
        if (!showingArchived) {
          loadNotes({ forceRefresh: true, showLoading: false });
        }
      } else if (data.type === 'share_count_updated') {
        // Our note's share count changed - reload to update the indicator
        invalidateNotesCache();
        if (!showingShared && !showingArchived) {
          loadNotes({ forceRefresh: true, showLoading: false });
        }
      } else if (data.type === 'permission_changed') {
        // Our permission on a shared note changed
        const noteIndex = notes.findIndex(n => n.id === data.noteId);
        if (noteIndex >= 0) {
          notes[noteIndex].permission = data.permission;
          // If we're currently editing this note, refresh only the permission-
          // dependent UI; what the user has typed must stay as it is.
          if (currentEditingNote && currentEditingNote.id === data.noteId) {
            currentEditingNote.permission = data.permission;
            applyEditPermissionUI(currentEditingNote);
          }
          syncCurrentViewCache();
          showToast(`${t('share.permission_changed_to')}: ${data.permission === 'edit' ? t('share.can_edit') : t('share.can_view')}`, 'info');
        }
      }
    } catch (e) {
      console.error('WebSocket message error:', e);
    }
  };

  socket.onclose = (event) => {
    if (socket !== ws) return; // replaced or signed out: not our business anymore
    console.log('WebSocket disconnected', event.code, event.reason);
    // Don't reconnect if server rejected (auth error)
    if (event.code === 1008) {
      console.log('WebSocket closed by server - authentication required');
      currentUser = null; // Clear user on auth failure
      showAuthScreen();
      return;
    }
    // Only reconnect if user is still logged in; back off so a server that is
    // down doesn't get hammered every few seconds by every open tab.
    if (currentUser) {
      console.log(`Reconnecting in ${wsReconnectDelay / 1000} seconds...`);
      wsReconnectTimer = setTimeout(() => { wsReconnectTimer = null; connectWebSocket(); }, wsReconnectDelay);
      wsReconnectDelay = Math.min(wsReconnectDelay * 2, 30000);
    } else {
      console.log('Not reconnecting - user not logged in');
    }
  };

  socket.onerror = (error) => {
    if (socket !== ws) return;
    console.error('WebSocket error:', error);
  };
}

// ===== PROFILE PICTURE (AVATAR) =====
function updateProfilePicture() {
  const profilePicElement = document.getElementById('user-profile-pic');
  if (currentUser) {
    const initials = currentUser.username.substring(0, 2).toUpperCase();
    const avatarColor = currentUser.avatarColor || '#1a73e8';
    profilePicElement.textContent = initials;
    profilePicElement.style.backgroundColor = avatarColor;
  } else {
    profilePicElement.textContent = '??';
    profilePicElement.style.backgroundColor = '#e8eaed';
  }
}

function openProfileModal() {
  // Update profile info
  const profileUsername = document.getElementById('profile-username');
  if (profileUsername && currentUser) {
    profileUsername.textContent = currentUser.username;
  }

  // Update created date toggle
  const dateToggle = document.getElementById('show-created-date-toggle');
  if (dateToggle) {
    dateToggle.checked = showCreatedDate;
  }

  // Update language selector
  const languageSelector = document.getElementById('language-selector');
  if (languageSelector) {
    languageSelector.value = currentLocale;
  }

  // Update profile picture preview with initials and color
  const profilePicPreview = document.getElementById('profile-picture-preview');
  if (profilePicPreview && currentUser) {
    const initials = currentUser.username.substring(0, 2).toUpperCase();
    const avatarColor = currentUser.avatarColor || '#1a73e8';
    profilePicPreview.textContent = initials;
    profilePicPreview.style.backgroundColor = avatarColor;

    // Highlight selected avatar color
    updateSelectedAvatarColor(avatarColor);

    // Highlight selected background theme
    const backgroundTheme = currentUser.backgroundTheme || 'default';
    updateSelectedTheme(backgroundTheme);
  }

  document.getElementById('profile-modal').classList.add('active');
}

function toggleShowCreatedDate() {
  showCreatedDate = !showCreatedDate;
  localStorage.setItem('showCreatedDate', showCreatedDate);
  loadNotes({ forceRefresh: true }); // Re-fetch notes with correct sort order
}

function closeProfileModal(event) {
  if (event && event.target.id !== 'profile-modal') return;
  document.getElementById('profile-modal').classList.remove('active');
}

// ===== AVATAR COLOR =====
async function selectAvatarColor(color) {
  try {
    const response = await apiFetch('/api/profile/avatar-color', {
      method: 'POST',
      body: JSON.stringify({ avatarColor: color })
    });

    if (response.ok) {
      currentUser.avatarColor = color;
      updateProfilePicture();
      updateSelectedAvatarColor(color);
    } else {
      showToast(t('profile.avatar_update_failed'), 'error');
    }
  } catch (error) {
    showToast(t('messages.network_error'), 'error');
  }
}

function updateSelectedAvatarColor(color) {
  // Remove selected class from all color options
  document.querySelectorAll('.avatar-color-option').forEach(btn => {
    btn.classList.remove('selected');
  });

  // Add selected class to the chosen color
  const selectedBtn = document.querySelector(`.avatar-color-option[data-color="${color}"]`);
  if (selectedBtn) {
    selectedBtn.classList.add('selected');
  }
}

// ===== BACKGROUND THEME FUNCTIONS =====

async function selectBackgroundTheme(theme) {
  try {
    const response = await apiFetch('/api/profile/background-theme', {
      method: 'POST',
      body: JSON.stringify({ theme })
    });

    if (response.ok) {
      currentUser.backgroundTheme = theme;
      applyBackgroundTheme(theme);
      updateSelectedTheme(theme);
    } else {
      showToast(t('profile.theme_update_failed'), 'error');
    }
  } catch (error) {
    showToast(t('messages.network_error'), 'error');
  }
}

function applyBackgroundTheme(theme) {
  const body = document.body;

  // Remove all theme classes
  body.classList.remove('theme-dark');

  // Apply theme-specific styles
  const themeColors = {
    'default': '#ffffff',
    'warm-beige': '#f5f1e8',
    'soft-blue': '#e8f4f8',
    'mint-green': '#e8f5e9',
    'light-lavender': '#f3e5f5',
    'dark': '#1e1e1e'
  };

  if (theme === 'dark') {
    // Add dark theme class (this sets all CSS variables)
    body.classList.add('theme-dark');
    // Remove inline style to let CSS class take precedence
    body.style.removeProperty('--bg-main');
  } else {
    // Set background color for light themes
    const color = themeColors[theme] || themeColors['default'];
    body.style.setProperty('--bg-main', color);
  }

  // Re-render notes to update colors when theme changes
  if (notes && notes.length > 0) {
    renderNotes();
  }

  // Update new note form color
  const newNoteForm = document.getElementById('new-note-form');
  if (newNoteForm && selectedColor) {
    newNoteForm.style.backgroundColor = getThemeAwareColor(selectedColor);
  }

  // Update modal content color if open
  if (currentEditingNote) {
    const modalContent = document.getElementById('modal-content');
    if (modalContent) {
      modalContent.style.backgroundColor = getThemeAwareColor(editingColor || currentEditingNote.color);
    }
  }
}

function updateSelectedTheme(theme) {
  // Remove selected class from all theme options
  document.querySelectorAll('.bg-color-option').forEach(btn => {
    btn.classList.remove('selected');
  });

  // Add selected class to the chosen theme
  const selectedBtn = document.querySelector(`.bg-color-option[data-theme="${theme}"]`);
  if (selectedBtn) {
    selectedBtn.classList.add('selected');
  }
}

// Change password
async function changePassword() {
  const currentPassword = document.getElementById('current-password').value;
  const newPassword = document.getElementById('new-password').value;
  const confirmNewPassword = document.getElementById('confirm-new-password').value;
  const messageDiv = document.getElementById('change-password-message');

  // Clear previous messages
  messageDiv.className = 'message hidden';
  messageDiv.textContent = '';

  if (!currentPassword || !newPassword || !confirmNewPassword) {
    messageDiv.textContent = t('profile.password_all_fields_required');
    messageDiv.className = 'message error-message';
    return;
  }

  if (newPassword !== confirmNewPassword) {
    messageDiv.textContent = t('profile.password_mismatch');
    messageDiv.className = 'message error-message';
    return;
  }

  // Client-side validation matching server requirements
  if (newPassword.length < 5) {
    messageDiv.textContent = t('auth.password_min_12');
    messageDiv.className = 'message error-message';
    return;
  }

  const cpBtn = document.querySelector('button[data-action="changePassword"]');
  setBtnBusy(cpBtn);

  try {
    const response = await apiFetch('/api/profile/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    });

    const data = await response.json();

    if (response.ok) {
      messageDiv.textContent = t('profile.password_changed_success');
      messageDiv.className = 'message success-message';
      // Clear form
      document.getElementById('current-password').value = '';
      document.getElementById('new-password').value = '';
      document.getElementById('confirm-new-password').value = '';
    } else {
      messageDiv.textContent = data.error || t('profile.password_change_failed');
      messageDiv.className = 'message error-message';
    }
  } catch (error) {
    messageDiv.textContent = t('errors.network_error');
    messageDiv.className = 'message error-message';
  } finally {
    clearBtnBusy(cpBtn);
  }
}

// Toggle password visibility
function togglePasswordVisibility(inputId) {
  const input = document.getElementById(inputId);
  const container = input.parentElement;
  const button = container.querySelector('.password-toggle-btn');

  if (input.type === 'password') {
    input.type = 'text';
    button.classList.add('active');
  } else {
    input.type = 'password';
    button.classList.remove('active');
  }
}

// Format created date for display
function formatCreatedDate(dateString) {
  if (!dateString) return '';
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now - date;
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  // If today, show time
  if (diffDays === 0) {
    return date.toLocaleTimeString(currentLocale, { hour: '2-digit', minute: '2-digit' });
  }
  // If this year, show date without year
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString(currentLocale, { month: 'short', day: 'numeric' });
  }
  // Otherwise show full date
  return date.toLocaleDateString(currentLocale, { year: 'numeric', month: 'short', day: 'numeric' });
}

// ===== NOTES FUNCTIONS =====

// Incremental update: Update or add a single note without full re-render
// Does a note belong in the list the current view shows? Mirrors the server
// (GET /api/notes): "archived" = own archived notes, "shared" = non-archived
// notes shared WITH us (not our own), default = every non-archived note.
function noteBelongsInCurrentView(note) {
  const archived = !!note.is_archived;
  if (showingArchived) return archived && isOwnNote(note);
  if (archived) return false;
  if (showingShared) return !isOwnNote(note);
  return true;
}

function isOwnNote(note) {
  if (note.user_id !== undefined && currentUser) return note.user_id === currentUser.id;
  const held = notes.find(n => n.id === note.id);
  return !(note.isShared || (held && held.isShared));
}

// Used for notes that arrive after the list was fetched (WebSocket, local
// saves) while a search is active. The server already filtered the fetched
// pages, so those are never filtered again. Like the server, it matches title,
// body and checklist item text.
function noteMatchesSearch(note) {
  const q = currentSearchQuery().toLowerCase();
  if (!q) return true;
  if ((note.title || '').toLowerCase().includes(q)) return true;
  if ((note.content || '').toLowerCase().includes(q)) return true;
  let items = note.checklist_items;
  if (typeof items === 'string') {
    try { items = JSON.parse(items); } catch (e) { items = []; }
  }
  return Array.isArray(items) && items.some(item => String(item && item.text || '').toLowerCase().includes(q));
}

// Images that are already loaded in the old card are moved into the new one
// instead of being created again. A co-edited note is saved every couple of
// seconds, and re-creating its <img> elements each time made the browser load
// and decode the pictures over and over.
function reuseLoadedImages(oldCard, newCard) {
  const loaded = new Map();
  oldCard.querySelectorAll('.note-images img').forEach(img => {
    if (img.complete && img.naturalWidth > 0) loaded.set(img.getAttribute('src'), img);
  });
  newCard.querySelectorAll('.note-images img').forEach(img => {
    const old = loaded.get(img.getAttribute('src'));
    if (old) { loaded.delete(img.getAttribute('src')); img.replaceWith(old); }
  });
}

// `toTop` moves the card first in its grid (our own save: newest first).
function updateSingleNote(note, { toTop = false } = {}) {
  if (!noteMatchesSearch(note)) {
    removeSingleNote(note.id);
    return;
  }

  const isPinned = note.is_pinned;
  const container = isPinned
    ? document.getElementById('pinned-notes-grid')
    : document.getElementById('notes-grid');

  // renderNotes() puts an empty-state <p> in the regular grid when there is
  // nothing to show; drop it before inserting the first real card, or it
  // lingers next to the note (and counts as a child in updateSectionVisibility).
  document.querySelectorAll('#notes-grid > p, #pinned-notes-grid > p').forEach(p => p.remove());

  // Find existing card (it may sit in the other grid if the pin changed)
  const existingCard = document.querySelector(`.note-card[data-note-id="${note.id}"]`);

  const tempDiv = document.createElement('div');
  tempDiv.innerHTML = renderNoteHTML(note);
  const newCard = tempDiv.firstElementChild;
  if (existingCard) reuseLoadedImages(existingCard, newCard);

  if (existingCard && existingCard.parentNode === container && !(toTop && container.firstElementChild !== existingCard)) {
    // Update the card where it is
    existingCard.replaceWith(newCard);
  } else {
    // New card, or one that has to move: put it at the beginning
    if (existingCard) existingCard.remove();
    container.insertBefore(newCard, container.firstChild);
  }

  // (Re-)calculate grid span for the card
  scheduleCardLayout([newCard]);

  // Update section visibility
  updateSectionVisibility();
}

// Remove a single note from DOM
function removeSingleNote(noteId) {
  const card = document.querySelector(`[data-note-id="${noteId}"]`);
  if (card) {
    card.remove();
    updateSectionVisibility();
    // Last card gone: show the empty state again instead of a blank page.
    if (document.querySelectorAll('.note-card').length === 0) renderNotes();
  }
}

// ----- Masonry-style card layout -----
// Each card spans as many 10px grid rows as it is tall. Done in two phases so
// the browser lays out only once: first everything is read (heights,
// truncation, colour), then everything is written (row span, fade colour).
const GRID_ROW_HEIGHT = 10; // Must match grid-auto-rows in layout.css
const GRID_GAP = 16;        // Must match gap in layout.css

function layoutCards(cards) {
  cards = cards.filter(card => card && card.isConnected);
  if (cards.length === 0) return;

  // Re-measuring an already laid-out card: drop the truncation padding first
  // so the natural size is measured (no-op for fresh cards).
  cards.forEach(card => card.classList.remove('truncated'));

  // Read phase
  const measured = cards.map(card => {
    const height = card.getBoundingClientRect().height;
    const truncated = card.scrollHeight > card.clientHeight;
    const rgb = truncated
      ? window.getComputedStyle(card).backgroundColor.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/)
      : null;
    return { card, height, truncated, rgb };
  });

  // Write phase
  measured.forEach(({ card, height, truncated, rgb }) => {
    card.style.gridRowEnd = `span ${Math.ceil((height + GRID_GAP) / (GRID_ROW_HEIGHT + GRID_GAP))}`;
    if (truncated) {
      card.classList.add('truncated');
      // CSS custom properties drive the fade-out gradient colour
      if (rgb) {
        card.style.setProperty('--card-color-r', rgb[1]);
        card.style.setProperty('--card-color-g', rgb[2]);
        card.style.setProperty('--card-color-b', rgb[3]);
      }
    }
  });
}

// Batch layout requests into one animation frame (render, image loads, ...)
const pendingLayoutCards = new Set();
function scheduleCardLayout(cards) {
  const wasEmpty = pendingLayoutCards.size === 0;
  cards.forEach(card => pendingLayoutCards.add(card));
  if (!wasEmpty) return;
  requestAnimationFrame(() => {
    const batch = [...pendingLayoutCards];
    pendingLayoutCards.clear();
    layoutCards(batch);
  });
}

function allNoteCards() {
  return [...document.querySelectorAll('#pinned-notes-grid .note-card:not(.skeleton-card), #notes-grid .note-card:not(.skeleton-card)')];
}

// Column widths change with the window, so row spans must be recomputed
let layoutResizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(layoutResizeTimer);
  layoutResizeTimer = setTimeout(() => scheduleCardLayout(allNoteCards()), 150);
});

// A lazy-loaded image changes its card's height once it has loaded.
// 'load' does not bubble, so listen in the capture phase.
document.addEventListener('load', (e) => {
  if (e.target.tagName !== 'IMG') return;
  const card = e.target.closest('.note-card');
  if (card) scheduleCardLayout([card]);
}, true);

// Update visibility of pinned/regular sections
function updateSectionVisibility() {
  const pinnedSection = document.getElementById('pinned-section');
  const pinnedGrid = document.getElementById('pinned-notes-grid');
  const otherLabel = document.getElementById('other-label');
  const regularGrid = document.getElementById('notes-grid');

  const hasPinned = pinnedGrid.children.length > 0;
  const hasRegular = regularGrid.children.length > 0;

  pinnedSection.style.display = hasPinned ? 'block' : 'none';
  otherLabel.style.display = (hasPinned && hasRegular) ? 'block' : 'none';
}

// Render a single note's HTML (extracted from renderNotes)
function renderNoteHTML(note) {
  let contentHtml = '';
  let shareIndicator = '';
  let ownerIndicator = '';
  let pinIndicator = '';

  // Show pin indicator if pinned
  if (note.is_pinned) {
    pinIndicator = '<div class="pin-indicator">📌</div>';
  }

  // Show owner and green share indicator if this is a note shared WITH me
  if (note.isShared && note.owner_username) {
    const initials = note.owner_username.substring(0, 2).toUpperCase();
    const avatarColor = note.owner_avatar_color || '#1a73e8';
    const ownerAvatar = `<div class="profile-initials-small" style="background-color: ${avatarColor};">${escapeHtml(initials)}</div>`;

    ownerIndicator = `
      <div class="note-owner">
        ${ownerAvatar}
        <span>${escapeHtml(note.owner_username)}</span>
      </div>
    `;
    // Green share indicator for notes shared with me
    shareIndicator = `<span class="share-indicator share-indicator--received" title="${t('notes.shared_by')} ${escapeHtml(note.owner_username)}">👥</span>`;
  }

  // Show blue share count if owned by user and shared with others
  if (!note.isShared && note.share_count > 0) {
    shareIndicator = `<span class="share-indicator share-indicator--sent" title="${t('notes.shared_with')} ${note.share_count} ${note.share_count === 1 ? t('notes.person') : t('notes.persons')}">👥 ${note.share_count}</span>`;
  }

  if (note.is_checklist && note.checklist_items) {
    const items = Array.isArray(note.checklist_items)
      ? note.checklist_items
      : JSON.parse(note.checklist_items || '[]');

    contentHtml = `
      <ul class="checklist">
        ${items.map(item => {
          if (isHeaderItem(item)) {
            return `<li class="checklist-header"><span>${linkify(item.text)}</span></li>`;
          }
          return `
          <li class="${item.checked ? 'checked' : ''}">
            <input type="checkbox" ${item.checked ? 'checked' : ''} disabled>
            <span>${linkify(item.text)}</span>
            ${confidenceBadgeHTML(item.confidence)}
          </li>
        `;
        }).join('')}
      </ul>
    `;
  } else {
    contentHtml = `<p>${linkify(note.content)}</p>`;
  }

  // Render images with lazy loading
  let imagesHtml = '';
  if (note.images && Array.isArray(note.images) && note.images.length > 0) {
    const imagesJson = JSON.stringify(note.images).replace(/'/g, '&#39;').replace(/"/g, '&quot;');
    imagesHtml = `
      <div class="note-images" data-stop>
        ${note.images.map(img => `
          <img src="/api/notes/image/${img}" alt="${t('notes.image_alt')}" loading="lazy" role="button" tabindex="0" data-action="openImageModal" data-arg="${img}">
        `).join('')}
      </div>
    `.replace('<div class="note-images"', `<div class="note-images" data-images="${imagesJson}"`);
  }

  // Format created date if enabled
  let dateHtml = '';
  if (showCreatedDate && note.created_at) {
    const formattedDate = formatCreatedDate(note.created_at);
    dateHtml = `<div class="note-created-date">${formattedDate}</div>`;
  }

  const themeColor = getThemeAwareColor(note.color);

  return `
    <div class="note-card" role="button" tabindex="0" data-note-id="${note.id}" style="background-color: ${escapeHtml(themeColor)}" data-action="openEditModal" data-arg="${note.id}">
      ${pinIndicator}
      ${ownerIndicator}
      ${note.title ? `<h3>${escapeHtml(note.title)}${dateHtml}</h3>` : dateHtml}
      ${contentHtml}
      ${imagesHtml}
      ${shareIndicator}
    </div>
  `;
}

async function loadNotes(options = {}) {
  const { forceRefresh = false, showLoading = true, append = false } = options;

  // Infinite-scroll pages never run in parallel, nor while a replacing load is
  // in flight (that load is about to swap the list the page would extend).
  if (append && (isLoadingMore || isLoadingNotes)) return;

  // Determine which cache key to use
  const cacheKey = showingArchived ? 'archived' : showingShared ? 'shared' : 'all';

  // The newest non-append call wins: it supersedes any older in-flight load
  // (whose result is then ignored). An append belongs to the list it was
  // started on, so it just remembers the current sequence number.
  const seq = append ? notesLoadSeq : ++notesLoadSeq;
  const epoch = authEpoch;

  // Append continues after the notes already held (not a counter of fetched
  // pages), so local creates/deletes can't cause duplicates or skipped notes.
  const offset = append ? notes.length : 0;

  // Build URL with pagination
  let url = showingArchived
    ? '/api/notes?archived=true'
    : showingShared
      ? '/api/notes?shared=true'
      : '/api/notes';

  // Add pagination params (use ? or & depending on existing params)
  const separator = url.includes('?') ? '&' : '?';
  url += `${separator}limit=${PAGE_SIZE}&offset=${offset}`;
  if (showCreatedDate) {
    url += '&sortBy=created_at';
  }
  // Server-side search: the client only ever holds the pages it has scrolled
  // through, so filtering locally would miss every older note. A search
  // bypasses the cache both ways (never served from it, never stored in it).
  const searchQuery = currentSearchQuery();
  if (searchQuery) {
    url += `&q=${encodeURIComponent(searchQuery)}`;
  }

  // Check cache first (if not forcing refresh and not appending)
  const cachedData = notesCache[cacheKey];
  const cacheTime = notesCache.timestamp[cacheKey] || 0;
  const cacheValid = !searchQuery && cachedData.notes.length > 0 && (Date.now() - cacheTime < CACHE_TTL) && !forceRefresh && !append;

  if (cacheValid) {
    // Use cached data immediately (this call superseded any in-flight load)
    isLoadingNotes = false;
    notes = cachedData.notes;
    hasMoreNotes = cachedData.hasMore;
    renderNotes();
    setupScrollObserver();
    return;
  }

  if (append) isLoadingMore = true; else isLoadingNotes = true;

  // A result is only applied if nobody signed out or started a newer load
  const isStale = () => epoch !== authEpoch || seq !== notesLoadSeq;

  // Show loading indicator
  if (showLoading && !append) {
    showNotesLoading();
  } else if (append) {
    showLoadingMore();
  }

  try {
    const response = await apiFetch(url);
    if (isStale()) return;
    if (response.ok) {
      const data = await response.json();
      if (isStale()) return;

      if (append) {
        // Append new notes to existing, skipping any we already hold
        const have = new Set(notes.map(n => n.id));
        notes = [...notes, ...data.notes.filter(n => !have.has(n.id))];
      } else {
        // Replace notes
        notes = data.notes;
      }

      hasMoreNotes = data.hasMore;

      // Update cache (search results are not cached)
      if (!searchQuery) {
        notesCache[cacheKey] = { notes, hasMore: hasMoreNotes, total: data.total };
        notesCache.timestamp[cacheKey] = Date.now();
      }

      renderNotes({ append });
      setupScrollObserver();
    } else if (!append) {
      // Clear the skeletons so users aren't stuck staring at a shimmer forever.
      showToast(t('messages.load_notes_failed'), 'error');
      renderNotes();
    }
  } catch (error) {
    if (isStale()) return;
    console.error('Failed to load notes:', error);
    if (!append) {
      showToast(t('messages.load_notes_failed'), 'error');
      renderNotes();
    }
  } finally {
    if (epoch === authEpoch) {
      if (append) {
        isLoadingMore = false;
        hideLoadingMore();
      } else if (seq === notesLoadSeq) {
        isLoadingNotes = false;
        hideLoadingMore();
      }
    }
  }
}

// Load more notes (called by infinite scroll)
async function loadMoreNotes() {
  if (!hasMoreNotes || isLoadingNotes || isLoadingMore) return;
  await loadNotes({ append: true, showLoading: false });
}

// Show loading state in notes grid (initial load)
function showNotesLoading() {
  const regularContainer = document.getElementById('notes-grid');
  const pinnedSection = document.getElementById('pinned-section');

  // Hide pinned section during load
  pinnedSection.style.display = 'none';

  // Show skeleton loading cards
  regularContainer.innerHTML = `
    <div class="note-card skeleton-card"></div>
    <div class="note-card skeleton-card"></div>
    <div class="note-card skeleton-card"></div>
    <div class="note-card skeleton-card"></div>
  `;
}

// Show loading indicator for "load more"
function showLoadingMore() {
  const sentinel = document.getElementById('scroll-sentinel');
  if (sentinel) {
    sentinel.innerHTML = `
      <div class="loading-more">
        <div class="note-card skeleton-card"></div>
        <div class="note-card skeleton-card"></div>
      </div>
    `;
  }
}

// Hide loading indicator for "load more"
function hideLoadingMore() {
  const sentinel = document.getElementById('scroll-sentinel');
  if (sentinel) {
    sentinel.innerHTML = '';
  }
}

// Setup Intersection Observer for infinite scroll
function setupScrollObserver() {
  // Cleanup existing observer
  if (scrollObserver) {
    scrollObserver.disconnect();
  }

  const sentinel = document.getElementById('scroll-sentinel');
  if (!sentinel || !hasMoreNotes) return;

  scrollObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting && hasMoreNotes && !isLoadingNotes && !isLoadingMore) {
        loadMoreNotes();
      }
    });
  }, {
    rootMargin: '200px' // Start loading 200px before reaching the sentinel
  });

  scrollObserver.observe(sentinel);
}

// Apply a note change we made ourselves (the HTTP response) to the current
// view without re-fetching page one — which reset the scroll position and
// re-rendered everything on every save. The WebSocket echo of the same change
// arrives afterwards and is idempotent. Other views' caches are dropped so
// they refetch on next switch; the current view's cache is kept in sync.
function applyLocalNoteChange(note) {
  const inView = noteBelongsInCurrentView(note) && noteMatchesSearch(note);
  const idx = notes.findIndex(n => n.id === note.id);
  if (!inView) {
    if (idx >= 0) notes.splice(idx, 1);
    removeSingleNote(note.id);
  } else {
    // Keep derived relationship fields (isShared, permission, owner_*,
    // share_count) that the raw row from the server doesn't carry.
    const merged = idx >= 0 ? { ...notes[idx], ...note } : note;
    if (idx >= 0) notes[idx] = merged; else notes.unshift(merged);
    // The card may have to move between the pinned and regular grids, and goes first.
    updateSingleNote(merged, { toTop: true });
  }
  syncCurrentViewCache();
}

function applyLocalNoteRemoval(noteId) {
  notes = notes.filter(n => n.id !== noteId);
  removeSingleNote(noteId);
  syncCurrentViewCache();
}

// Drop the other views' caches and store the current `notes` array as the
// current view's cache (loadNotes() may have replaced the array object).
function syncCurrentViewCache() {
  const current = showingArchived ? 'archived' : showingShared ? 'shared' : 'all';
  for (const key of ['all', 'archived', 'shared']) {
    if (key !== current) invalidateNotesCache(key);
  }
  // While a view switch is still loading, `notes` belongs to the previous view.
  if (!currentSearchQuery() && !isLoadingNotes) {
    notesCache[current] = { notes, hasMore: hasMoreNotes, total: notesCache[current].total };
    notesCache.timestamp[current] = Date.now();
  }
}

// Invalidate cache for a specific key or all
function invalidateNotesCache(cacheKey = null) {
  if (cacheKey) {
    notesCache[cacheKey] = { notes: [], hasMore: true, total: 0 };
    notesCache.timestamp[cacheKey] = 0;
  } else {
    // Invalidate all caches
    notesCache.all = { notes: [], hasMore: true, total: 0 };
    notesCache.archived = { notes: [], hasMore: true, total: 0 };
    notesCache.shared = { notes: [], hasMore: true, total: 0 };
    notesCache.timestamp = {};
  }
}

// Pre-fetch archived notes in background (for faster switching)
function prefetchArchivedNotes() {
  if (notesCache.archived.notes.length > 0) return; // Already cached

  // Fetch silently in background (just first page)
  apiFetch(`/api/notes?archived=true&limit=${PAGE_SIZE}&offset=0`)
    .then(response => response.ok ? response.json() : null)
    .then(data => {
      if (data) {
        notesCache.archived = { notes: data.notes, hasMore: data.hasMore, total: data.total };
        notesCache.timestamp.archived = Date.now();
      }
    })
    .catch(() => {}); // Silently ignore errors
}

function renderNotes(options = {}) {
  const { append = false } = options;
  const regularContainer = document.getElementById('notes-grid');
  const pinnedContainer = document.getElementById('pinned-notes-grid');
  const pinnedSection = document.getElementById('pinned-section');
  const otherLabel = document.getElementById('other-label');
  // `notes` is already what the server returned for the current search (which
  // also covers checklist items), so it is not filtered again here.
  const filteredNotes = notes;

  // Separate pinned and regular notes
  const pinnedNotes = filteredNotes.filter(note => note.is_pinned);
  const regularNotes = filteredNotes.filter(note => !note.is_pinned);

  // Sort each group by date descending (newest first)
  const sortField = showCreatedDate ? 'created_at' : 'updated_at';
  pinnedNotes.sort((a, b) => new Date(b[sortField]) - new Date(a[sortField]));
  regularNotes.sort((a, b) => new Date(b[sortField]) - new Date(a[sortField]));

  // Show/hide sections
  if (pinnedNotes.length > 0) {
    pinnedSection.style.display = 'block';
    // Show "ANDRA" label only if there are both pinned and regular notes
    otherLabel.style.display = regularNotes.length > 0 ? 'block' : 'none';
  } else {
    pinnedSection.style.display = 'none';
    otherLabel.style.display = 'none';
  }

  if (filteredNotes.length === 0) {
    const emptyMessage = showingShared
      ? t('messages.no_shared_notes')
      : showingArchived
        ? t('messages.no_archived_notes')
        : t('messages.no_notes');
    regularContainer.innerHTML = `<p class="notes-empty">${emptyMessage}</p>`;
    pinnedContainer.innerHTML = '';
    return;
  }

  let cardsToLayout = null; // null = measure every card (full render)
  if (append) {
    // Append mode: Only add new notes that aren't already rendered
    const existingIds = new Set(
      [...regularContainer.querySelectorAll('.note-card'), ...pinnedContainer.querySelectorAll('.note-card')]
        .map(card => parseInt(card.dataset.noteId))
    );

    const newPinnedNotes = pinnedNotes.filter(note => !existingIds.has(note.id));
    const newRegularNotes = regularNotes.filter(note => !existingIds.has(note.id));

    // Append new notes
    if (newPinnedNotes.length > 0) {
      pinnedContainer.insertAdjacentHTML('beforeend', newPinnedNotes.map(note => renderNoteHTML(note)).join(''));
    }
    if (newRegularNotes.length > 0) {
      regularContainer.insertAdjacentHTML('beforeend', newRegularNotes.map(note => renderNoteHTML(note)).join(''));
    }
    // Only the cards that were just added need measuring
    cardsToLayout = allNoteCards().filter(card => !existingIds.has(parseInt(card.dataset.noteId)));
  } else {
    // Full render mode: Replace all notes
    pinnedContainer.innerHTML = pinnedNotes.map(note => renderNoteHTML(note)).join('');
    regularContainer.innerHTML = regularNotes.map(note => renderNoteHTML(note)).join('');
  }

  scheduleCardLayout(cardsToLayout || allNoteCards());
}

async function saveNote() {
  const title = document.getElementById('new-note-title').value.trim();
  const content = document.getElementById('new-note-content').value.trim();

  let checklistItems = null;
  if (isChecklistMode) {
    checklistItems = getChecklistItems('checklist-items');
  }

  if (!title && !content && (!checklistItems || checklistItems.length === 0) && newNoteImages.length === 0) {
    return;
  }

  if (isSavingNote) return;
  isSavingNote = true;
  const saveBtn = document.getElementById('save-note-btn');
  setBtnBusy(saveBtn, t('messages.saving'));

  try {
    const response = await apiFetch('/api/notes', {
      method: 'POST',
      body: JSON.stringify({
        title,
        content,
        color: selectedColor,
        is_checklist: isChecklistMode,
        checklist_items: checklistItems,
        images: newNoteImages
      })
    });

    if (response.ok) {
      const result = await response.json();
      if (result.duplicatesSkipped > 0) {
        showToast(
          result.duplicatesSkipped === 1
            ? t('messages.duplicate_skipped')
            : `${result.duplicatesSkipped} ${t('messages.duplicates_skipped')}`,
          'info'
        );
      }
      document.getElementById('new-note-title').value = '';
      document.getElementById('new-note-content').value = '';
      selectedColor = '#ffffff';
      isChecklistMode = false;
      newNoteImages = [];
      newNoteRemovedImages = [];
      document.getElementById('checklist-container').style.display = 'none';
      document.getElementById('images-container').style.display = 'none';
      document.getElementById('images-preview').innerHTML = '';
      document.getElementById('new-note-form').style.backgroundColor = getThemeAwareColor('#ffffff');
      document.getElementById('checklist-items').innerHTML = '';
      applyLocalNoteChange(result);
      showToast(t('messages.note_saved'), 'success');
    } else if (response.status === 403) {
      showToast(t('messages.session_expired'), 'error');
    } else {
      showToast(t('messages.save_note_failed'), 'error');
    }
  } catch (error) {
    console.error('Failed to save note:', error);
    showToast(t('messages.save_note_failed'), 'error');
  } finally {
    isSavingNote = false;
    clearBtnBusy(saveBtn);
  }
}

// ===== AUTOMATIC UPDATE =====
// A phone keeps the app open (or suspended) for days, so it would go on running
// old code after the server was upgraded. Each built index.html carries a build
// id; when the server reports a different one, the page reloads itself as soon
// as that cannot cost the user anything (nothing open, nothing half-written).
const APP_BUILD = document.querySelector('meta[name="kreep-build"]')?.content || null;
let pendingBuild = null;
let buildReloadTimer = null;

async function checkForNewBuild() {
  if (!APP_BUILD) return; // dev server without a build: nothing to compare
  try {
    const response = await fetch('/api/version', { cache: 'no-store' });
    if (!response.ok) return;
    const { build } = await response.json();
    if (!build || build === APP_BUILD) return;
    pendingBuild = build;
    if (!buildReloadTimer) buildReloadTimer = setInterval(tryBuildReload, 5000);
    tryBuildReload();
  } catch (e) { /* offline: the next reconnect checks again */ }
}

function safeToReload() {
  if (document.querySelector('.modal.active')) return false; // editor, sharing, settings, image viewer...
  if (isSavingNote || newNoteImages.length > 0) return false;
  const typed = ['new-note-title', 'new-note-content']
    .some(id => (document.getElementById(id)?.value || '').trim() !== '');
  const listed = [...document.querySelectorAll('#checklist-items input[type="text"]')].some(el => el.value.trim() !== '');
  return !typed && !listed;
}

function tryBuildReload() {
  if (!pendingBuild || !safeToReload()) return;
  // Never reload twice for the same build: if the reload did not bring the new
  // code (a proxy serving a stale page), looping would make the app unusable.
  try {
    if (sessionStorage.getItem('kreep-reloaded-for') === pendingBuild) { clearInterval(buildReloadTimer); return; }
    sessionStorage.setItem('kreep-reloaded-for', pendingBuild);
  } catch (e) { return; }
  location.reload();
}

// ===== LIVE CO-EDITING =====
// Two people (or two devices) can have the same note open. Every save is
// guarded by the note's version; when someone else saved first, their version
// is merged into the editor (NoteMerge, see note-merge.js) instead of one save
// overwriting the other. That applies to every note. Notes that are shared
// additionally save themselves while you type, so the other person sees the
// changes as they happen; private notes keep the explicit "Update" button.
const LIVE_SAVE_IDLE_MS = 800;      // save this long after the last keystroke...
const LIVE_SAVE_MAX_WAIT_MS = 3000; // ...but at least this often while typing non-stop
const LIVE_SAVE_MIN_GAP_MS = 2000;  // never more often than this (API rate limit: 100/min per IP)
let liveSaveTimer = null;
let liveDirtySince = 0;
let liveLastSaveAt = 0;
let liveRetryDelay = 0;
let liveSaveBlocked = false;   // the server refused (no longer editable): stop trying
let liveStatus = '';           // '', 'saving', 'saved', 'retry'
let isClosingLive = false;
let editSaveChain = Promise.resolve(); // saves of the open note run one at a time
let editSavesInFlight = 0;
let editorComposing = false;   // an IME composition is in progress in the editor
let queuedRemoteNote = null;   // arrived during a save/composition; merged right after
let presentUsers = [];         // others who have the open note open right now

function resetLiveEditState() {
  clearTimeout(liveSaveTimer);
  liveSaveTimer = null;
  liveDirtySince = 0;
  liveLastSaveAt = 0;
  liveRetryDelay = 0;
  liveSaveBlocked = false;
  liveStatus = '';
  editorComposing = false;
  queuedRemoteNote = null;
  presentUsers = [];
  editBase = null;
}

// Checklist items the way the editor reads them back (getChecklistItems), so a
// server note and the form compare equal when nothing was edited.
function normalizeChecklistItems(items) {
  const out = [];
  for (const item of Array.isArray(items) ? items : []) {
    const text = String((item && item.text) || '').trim();
    if (!text) continue;
    if (isHeaderItem(item)) {
      out.push({ text, checked: false, isHeader: true });
      continue;
    }
    const entry = { text, checked: !!item.checked };
    if (Number.isInteger(item.confidence) && item.confidence >= 1 && item.confidence <= 10) entry.confidence = item.confidence;
    out.push(entry);
  }
  return out;
}

// A note from the server as a merge state.
function noteToState(note) {
  let items = note.checklist_items;
  if (typeof items === 'string') {
    try { items = JSON.parse(items); } catch (e) { items = null; }
  }
  const isChecklist = !!(note.is_checklist && items);
  return {
    title: String(note.title || '').trim(),
    content: String(note.content || '').replace(/\r\n?/g, '\n'),
    is_checklist: isChecklist,
    items: isChecklist ? normalizeChecklistItems(items) : [],
    color: note.color,
    images: Array.isArray(note.images) ? [...note.images] : []
  };
}

// The editor as a merge state. Images marked for removal still count as
// present: they only leave the note when the editor is closed or saved.
function readEditorState() {
  const isChecklist = document.getElementById('edit-checklist-container').style.display !== 'none';
  return {
    title: document.getElementById('edit-note-title').value.trim(),
    content: document.getElementById('edit-note-content').value,
    is_checklist: isChecklist,
    items: isChecklist ? getChecklistItems('edit-checklist-items') : [],
    color: editingColor || currentEditingNote.color,
    images: [...editNoteImages, ...editNoteRemovedImages]
  };
}

function statePayload(state, isArchived, images) {
  return {
    title: state.title.trim(),
    content: state.content.trim(),
    color: state.color,
    is_checklist: state.is_checklist,
    checklist_items: state.is_checklist ? state.items : null,
    is_archived: isArchived,
    images: images || state.images
  };
}

// What a save would send. `final` drops the images marked for removal; the
// saves made while typing keep them, so the removal can still be undone.
function buildEditPayload(final) {
  return statePayload(readEditorState(), currentEditingNote.is_archived, final ? [...editNoteImages] : null);
}

// Canonical string of a payload, for "is there anything to save?" comparisons.
function payloadKey(p) {
  return JSON.stringify([
    p.title, p.content, p.color, !!p.is_checklist,
    (p.checklist_items || []).map(i => [i.text, !!i.checked, i.isHeader === true, i.confidence || 0]),
    !!p.is_archived, p.images || []
  ]);
}

function editChecklistRowHTML(item, canEdit) {
  if (isHeaderItem(item)) {
    return `
      <div class="checklist-item checklist-header" data-header="true">
        <input type="text" value="${escapeHtml(item.text)}" ${!canEdit ? 'disabled' : ''}>
        <button data-action="removeEditChecklistItem"${canEdit ? '' : ' style="display:none"'}>×</button>
      </div>
    `;
  }
  const confAttr = Number.isInteger(item.confidence) ? ` data-confidence="${item.confidence}"` : '';
  return `
      <div class="checklist-item"${confAttr}>
        <input type="checkbox" ${item.checked ? 'checked' : ''} ${!canEdit ? 'disabled' : ''}>
        <input type="text" value="${escapeHtml(item.text)}" ${!canEdit ? 'disabled' : ''}>
        ${confidenceBadgeHTML(item.confidence)}
        <button data-action="removeEditChecklistItem"${canEdit ? '' : ' style="display:none"'}>×</button>
      </div>
    `;
}

function canEditOpenNote() {
  return !!currentEditingNote && (!currentEditingNote.isShared || currentEditingNote.permission === 'edit');
}

// Shared notes save themselves while the editor is open.
function liveEditActive() {
  if (!currentEditingNote || !editBase || liveSaveBlocked || !canEditOpenNote()) return false;
  if (currentEditingNote.isShared) return true;
  const listed = notes.find(n => n.id === currentEditingNote.id) || currentEditingNote;
  return listed.share_count > 0;
}

// Set a field's text without losing the caret of whoever is typing in it.
function setFieldValue(el, value, mapOffset) {
  if (el.value === value) return;
  const focused = document.activeElement === el;
  const start = el.selectionStart, end = el.selectionEnd, scrollTop = el.scrollTop;
  el.value = value;
  if (focused && start !== null) {
    const map = mapOffset || ((o) => Math.min(o, value.length));
    try { el.setSelectionRange(map(start), map(end)); } catch (e) { /* not a text field */ }
  }
  el.scrollTop = scrollTop;
}

// Bring the checklist rows in line with the merged items. Rows the local user
// already has are kept as they are (focus, caret and half-typed text survive);
// only rows that are new from the other side are created, and rows the other
// side removed are dropped. Empty rows (being typed into) stay where they are.
function reconcileChecklistRows(merged, canEdit) {
  const container = document.getElementById('edit-checklist-items');
  const textOf = (row) => row.querySelector('input[type="text"]');
  const localRows = [...container.querySelectorAll('.checklist-item')].filter(row => textOf(row).value.trim());
  const used = new Set();

  const desired = merged.items.map((item, i) => {
    const li = merged.localIndex[i];
    let row = li >= 0 ? localRows[li] : null;
    const sameKind = row
      && (row.dataset.header === 'true') === (item.isHeader === true)
      && (parseInt(row.dataset.confidence, 10) || 0) === (item.confidence || 0);
    if (sameKind) {
      const input = textOf(row);
      if (input.value.trim() !== item.text) setFieldValue(input, item.text);
      const box = row.querySelector('input[type="checkbox"]');
      if (box && box.checked !== !!item.checked) box.checked = !!item.checked;
    } else {
      const tpl = document.createElement('template');
      tpl.innerHTML = editChecklistRowHTML(item, canEdit).trim();
      row = tpl.content.firstElementChild;
    }
    used.add(row);
    return row;
  });

  localRows.forEach(row => { if (!used.has(row)) row.remove(); });

  // Existing rows are already in the right relative order, so they are never
  // moved (moving a focused input would blur it); new rows are slotted in.
  let cursor = container.firstElementChild;
  for (const row of desired) {
    if (row.parentNode === container) {
      cursor = row.nextElementSibling;
    } else {
      container.insertBefore(row, cursor);
    }
  }
}

// Write a merge result into the editor, touching only what actually differs
// from what is there (`local`).
function applyMergedState(merged, local) {
  const canEdit = canEditOpenNote();
  if (merged.title !== local.title) setFieldValue(document.getElementById('edit-note-title'), merged.title);

  if (merged.color !== local.color) {
    editingColor = merged.color;
    document.getElementById('modal-content').style.backgroundColor = getThemeAwareColor(merged.color);
  }

  // Images. The arrays are changed in place: an upload in progress holds on to them.
  const removed = editNoteRemovedImages.filter(img => merged.images.includes(img));
  const active = merged.images.filter(img => !removed.includes(img));
  if (JSON.stringify(active) !== JSON.stringify(editNoteImages) || removed.length !== editNoteRemovedImages.length) {
    editNoteImages.splice(0, editNoteImages.length, ...active);
    editNoteRemovedImages.splice(0, editNoteRemovedImages.length, ...removed);
    document.getElementById('edit-images-container').style.display = (active.length || removed.length) ? 'block' : 'none';
    renderImagePreview('edit-images-preview', editNoteImages, canEdit);
  }

  const container = document.getElementById('edit-checklist-container');
  const contentEl = document.getElementById('edit-note-content');
  const itemsEl = document.getElementById('edit-checklist-items');
  if (merged.is_checklist !== local.is_checklist) {
    // The other side switched between text and checklist.
    container.style.display = merged.is_checklist ? 'block' : 'none';
    contentEl.style.display = merged.is_checklist ? 'none' : 'block';
    document.getElementById('edit-checklist-toggle').textContent = merged.is_checklist ? '☑' : '☐';
    itemsEl.innerHTML = merged.is_checklist ? merged.items.map(item => editChecklistRowHTML(item, canEdit)).join('') : '';
    contentEl.value = merged.content;
  } else if (merged.is_checklist) {
    reconcileChecklistRows(merged, canEdit);
    if (merged.content !== local.content) contentEl.value = merged.content;
  } else {
    setFieldValue(contentEl, merged.content, merged.mapOffset);
  }
}

// Merge a newer server version of the open note into the editor. Returns false
// when it is not newer than what the editor is already synced with (our own
// save echoed back over the WebSocket, or a stale broadcast).
function mergeRemoteIntoEditor(remoteNote) {
  if (!currentEditingNote || !editBase || remoteNote.id !== currentEditingNote.id) return false;
  if (!(remoteNote.version > editBase.version)) return false;
  const remote = noteToState(remoteNote);
  const local = readEditorState();
  applyMergedState(NoteMerge.mergeNote(editBase.state, local, remote), local);
  adoptServerNote(remoteNote, payloadKey(statePayload(remote, remoteNote.is_archived)));
  return true;
}

// The editor is now based on this server version.
function adoptServerNote(serverNote, syncedKey) {
  editBase = { state: noteToState(serverNote), version: serverNote.version };
  for (const field of ['version', 'updated_at', 'is_archived', 'title', 'content', 'color', 'is_checklist', 'checklist_items', 'images']) {
    if (field in serverNote) currentEditingNote[field] = serverNote[field];
  }
  originalEditState = syncedKey;
  snapshotLocked = true;
}

// A change to the open note arrived (WebSocket, or a refreshed list).
function receiveRemoteForEditor(note) {
  if (!currentEditingNote || note.id !== currentEditingNote.id) return;
  if (editSavesInFlight > 0 || editorComposing) {
    // Mid-save we cannot tell our own echo from someone else's change, and
    // rewriting a field mid-composition would break the input. Merge right after.
    if (!queuedRemoteNote || note.version > queuedRemoteNote.version) queuedRemoteNote = note;
    return;
  }
  if (mergeRemoteIntoEditor(note)) scheduleLiveSave();
}

function drainQueuedRemote() {
  if (!queuedRemoteNote || editSavesInFlight > 0 || editorComposing) return;
  const note = queuedRemoteNote;
  queuedRemoteNote = null;
  receiveRemoteForEditor(note);
}

// Save the open note. Never overwrites someone else's save: if the note has
// moved on, their version is merged into the editor and the save is retried
// with the combined result. Resolves to { ok, result } / { ok: false, status }
// / { gone: true } (the editor was closed or switched notes meanwhile).
// `final` and `isArchived`: see buildEditPayload / the archive button.
function saveEditedNote({ final = true, isArchived } = {}) {
  const noteId = currentEditingNote.id;
  const stillOpen = () => !!currentEditingNote && currentEditingNote.id === noteId && !!editBase;
  const run = async () => {
    if (!stillOpen()) return { ok: false, gone: true };
    editSavesInFlight++;
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const payload = buildEditPayload(final);
        if (isArchived !== undefined) payload.is_archived = isArchived;
        const response = await apiFetch(`/api/notes/${noteId}`, {
          method: 'PUT',
          body: JSON.stringify({
            ...payload,
            // Optimistic concurrency: the server rejects (409) if the note
            // changed since the version this editor is based on.
            expected_version: editBase.version > 0 ? editBase.version : undefined,
            expected_updated_at: currentEditingNote.updated_at
          })
        });

        if (response.ok) {
          const result = await response.json();
          if (stillOpen()) {
            const savedImages = Array.isArray(result.images) ? result.images : [];
            if (JSON.stringify(savedImages) !== JSON.stringify(payload.images)) {
              // The server dropped duplicate images: follow it.
              const removed = final ? [] : editNoteRemovedImages.filter(img => savedImages.includes(img));
              editNoteImages.splice(0, editNoteImages.length, ...savedImages.filter(img => !removed.includes(img)));
              editNoteRemovedImages.splice(0, editNoteRemovedImages.length, ...removed);
              renderImagePreview('edit-images-preview', editNoteImages, true);
            }
            adoptServerNote(result, payloadKey({ ...payload, images: savedImages }));
          }
          applyLocalNoteChange(result);
          return { ok: true, result };
        }
        if (response.status === 409) {
          const body = await response.json().catch(() => null);
          if (!stillOpen()) return { ok: false, gone: true };
          if (body && body.note && mergeRemoteIntoEditor(body.note)) continue;
        }
        return { ok: false, status: response.status };
      }
      return { ok: false, status: 409 };
    } finally {
      editSavesInFlight--;
      drainQueuedRemote();
    }
  };
  const done = editSaveChain.then(run, run);
  editSaveChain = done.catch(() => {});
  return done;
}

// Something in the editor may have changed: save soon (shared notes only).
function scheduleLiveSave() {
  if (!liveEditActive()) return;
  const now = Date.now();
  if (!liveDirtySince) liveDirtySince = now;
  const wanted = Math.min(now + LIVE_SAVE_IDLE_MS, liveDirtySince + LIVE_SAVE_MAX_WAIT_MS);
  const at = Math.max(wanted, liveLastSaveAt + LIVE_SAVE_MIN_GAP_MS, now + liveRetryDelay);
  clearTimeout(liveSaveTimer);
  liveSaveTimer = setTimeout(runLiveSave, Math.max(0, at - now));
}

const liveEditorDirty = () => payloadKey(buildEditPayload(false)) !== originalEditState;

async function runLiveSave() {
  clearTimeout(liveSaveTimer);
  liveSaveTimer = null;
  if (!liveEditActive() || !snapshotLocked || isClosingLive) return;
  liveDirtySince = 0;
  if (!liveEditorDirty()) return;

  const noteId = currentEditingNote.id;
  liveLastSaveAt = Date.now();
  setLiveStatus('saving');
  let outcome;
  try {
    outcome = await saveEditedNote({ final: false });
  } catch (error) {
    console.error('Live save failed:', error);
    outcome = { ok: false, status: 0 };
  }
  if (outcome.gone || !currentEditingNote || currentEditingNote.id !== noteId) return;

  if (outcome.ok) {
    liveRetryDelay = 0;
    setLiveStatus('saved');
  } else if (outcome.status === 403 || outcome.status === 404) {
    // Signed out, or the note was deleted / our edit permission withdrawn.
    // What is typed stays in the editor so it can be copied out.
    liveSaveBlocked = true;
    setLiveStatus('');
    showToast(t(outcome.status === 403 ? 'messages.session_expired' : 'collab.no_longer_editable'), 'error');
    return;
  } else {
    // Offline, rate-limited or a server error: keep the text and try again.
    liveRetryDelay = Math.min((liveRetryDelay || 1000) * 2, 30000);
    setLiveStatus('retry');
  }
  // Typed during the save, or the save has to be retried
  if (liveEditActive() && liveEditorDirty()) scheduleLiveSave();
}

// Closing a co-edited note: save what is left, then close.
async function flushLiveAndClose() {
  if (isClosingLive) return;
  isClosingLive = true;
  clearTimeout(liveSaveTimer);
  liveSaveTimer = null;
  let outcome;
  try {
    outcome = await saveEditedNote({ final: true });
  } catch (error) {
    outcome = { ok: false, status: 0 };
  } finally {
    isClosingLive = false;
  }
  if (outcome.gone) return;
  if (outcome.ok) forceCloseEditModal();
  else showUnsavedChangesDialog(); // could not save: let the user stay or discard
}

function setLiveStatus(status) {
  liveStatus = status;
  updateCollabBar();
}

// The line in the editor that shows who else is here and the save state.
function updateCollabBar() {
  const bar = document.getElementById('edit-collab-bar');
  if (!bar) return;
  const live = liveEditActive();
  const names = presentUsers.map(u => u.username).join(', ');
  document.getElementById('edit-presence').textContent = names ? `👥 ${names} · ${t('collab.also_here')}` : '';
  const statusKey = { saving: 'collab.saving', saved: 'collab.saved', retry: 'collab.retrying' }[liveStatus];
  document.getElementById('edit-live-status').textContent = live ? t(statusKey || 'collab.autosave') : '';
  bar.classList.toggle('hidden', !names && !live);
}

function renderPresence(users) {
  presentUsers = (Array.isArray(users) ? users : []).filter(u => u && (!currentUser || u.id !== currentUser.id));
  updateCollabBar();
}

// Tell the server which note this tab has open (null = none), so the others
// who share it can see that we are here.
function sendPresence(noteId) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try { ws.send(JSON.stringify({ type: 'presence', noteId })); } catch (e) { /* socket closing */ }
}

function setupLiveEditing() {
  const modal = document.getElementById('modal-content');
  if (!modal) return;
  // Any typing, ticking, adding/removing of rows, colour or image change.
  // Capturing, because some handlers inside (the colour buttons) stop propagation.
  for (const type of ['input', 'change', 'click']) modal.addEventListener(type, () => scheduleLiveSave(), true);
  modal.addEventListener('compositionstart', () => { editorComposing = true; });
  modal.addEventListener('compositionend', () => { editorComposing = false; drainQueuedRemote(); });
  // Leaving the tab or app (phones may never come back to it): save now.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && liveSaveTimer) runLiveSave();
  });
  window.addEventListener('online', () => { liveRetryDelay = 0; scheduleLiveSave(); });
}

function openEditModal(noteId) {
  const note = notes.find(n => n.id === noteId);
  if (!note) return;

  currentEditingNote = note;
  // The picked colour lives here until the note is saved; the list object stays untouched.
  editingColor = note.color;
  resetLiveEditState();
  editBase = { state: noteToState(note), version: Number.isInteger(note.version) ? note.version : 0 };

  document.getElementById('edit-note-title').value = note.title || '';
  document.getElementById('edit-note-content').value = note.content || '';
  document.getElementById('modal-content').style.backgroundColor = getThemeAwareColor(note.color);

  // Show/hide edit options based on permission
  const canEdit = !note.isShared || note.permission === 'edit';
  applyEditPermissionUI(note);

  // Pin button - available to everyone; pin is per-user, so a recipient can
  // pin/unpin a shared note in their own view without affecting the owner.
  const pinBtn = document.getElementById('pin-note-btn');
  if (pinBtn) {
    pinBtn.style.display = 'inline-block';
    pinBtn.textContent = note.is_pinned ? '📍' : '📌'; // 📍 = pinned, 📌 = unpinned
    setIconLabel(pinBtn, note.is_pinned ? t('notes.unpin_title') : t('notes.pin_title'));
  }

  if (note.is_checklist && note.checklist_items) {
    const items = Array.isArray(note.checklist_items)
      ? note.checklist_items
      : JSON.parse(note.checklist_items || '[]');

    document.getElementById('edit-checklist-container').style.display = 'block';
    document.getElementById('edit-note-content').style.display = 'none';
    document.getElementById('edit-checklist-toggle').textContent = '☑';

    const container = document.getElementById('edit-checklist-items');
    container.innerHTML = items.map(item => editChecklistRowHTML(item, canEdit)).join('');
  } else {
    document.getElementById('edit-checklist-container').style.display = 'none';
    document.getElementById('edit-note-content').style.display = 'block';
    document.getElementById('edit-checklist-toggle').textContent = '☐';
  }

  // Handle images
  editNoteImages = note.images && Array.isArray(note.images) ? [...note.images] : [];
  editNoteRemovedImages = [];
  if (editNoteImages.length > 0) {
    document.getElementById('edit-images-container').style.display = 'block';
    renderImagePreview('edit-images-preview', editNoteImages, canEdit);
  } else {
    document.getElementById('edit-images-container').style.display = 'none';
  }

  // Reset snapshot lock during initialization
  snapshotLocked = false;
  originalEditState = null;

  document.getElementById('edit-modal').classList.add('active');

  sendPresence(note.id);
  updateCollabBar();

  // Take snapshot AFTER DOM is fully stabilized (double rAF). It is taken from
  // the editor rather than from the note, so anything the form normalises on
  // its own (trimmed text, dropped empty rows) never counts as an edit.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      // Closed again, another note opened, or a remote change already synced it
      if (currentEditingNote !== note || snapshotLocked) return;
      originalEditState = payloadKey(buildEditPayload(true));
      snapshotLocked = true;
    });
  });
}

// Permission-dependent parts of the edit modal (enabled/disabled fields and
// buttons). Separate from openEditModal so a permission_changed event can
// refresh them without touching what the user has typed.
function applyEditPermissionUI(note) {
  const canEdit = !note.isShared || note.permission === 'edit';
  const canDelete = !note.isShared; // Only owner can delete
  const canShare = !note.isShared; // Only owner can share

  document.getElementById('edit-note-title').disabled = !canEdit;
  document.getElementById('edit-note-content').disabled = !canEdit;
  document.getElementById('edit-checklist-toggle').disabled = !canEdit;
  document.getElementById('update-note-btn').style.display = canEdit ? 'inline-block' : 'none';
  document.getElementById('delete-note-btn').style.display = canDelete ? 'inline-block' : 'none';
  document.getElementById('archive-note-btn').style.display = canEdit ? 'inline-block' : 'none';
  document.getElementById('share-note-btn').style.display = canShare ? 'inline-block' : 'none';

  // Dismiss share button - only for recipients of shared notes
  document.getElementById('dismiss-share-btn').style.display = note.isShared ? 'inline-block' : 'none';

  // Checklist rows: inputs and per-row remove buttons
  document.querySelectorAll('#edit-checklist-items input').forEach(input => { input.disabled = !canEdit; });
  document.querySelectorAll('#edit-checklist-items button[data-action="removeEditChecklistItem"]').forEach(btn => { btn.style.display = canEdit ? '' : 'none'; });

  // Image remove buttons
  if (document.getElementById('edit-images-container').style.display !== 'none') {
    renderImagePreview('edit-images-preview', editNoteImages, canEdit);
  }
}

// Check if there are unsaved changes in the edit modal
function hasUnsavedChanges() {
  // Don't report changes until snapshot is locked (after initialization)
  if (!snapshotLocked || !currentEditingNote || originalEditState === null) return false;
  return payloadKey(buildEditPayload(true)) !== originalEditState;
}

function closeEditModal(event) {
  // Allow closing from backdrop click or direct call (X button)
  // If event exists and target is not the modal backdrop, it's a click inside - ignore
  if (event && event.target && event.target.id !== 'edit-modal') {
    // But allow if it's the close button being clicked
    if (!event.target.classList.contains('modal-close-btn') &&
        !event.target.closest('.modal-close-btn')) {
      return;
    }
  }

  // Check for unsaved changes
  if (hasUnsavedChanges()) {
    // A co-edited note saves itself: finish that instead of asking.
    if (liveEditActive()) flushLiveAndClose();
    else showUnsavedChangesDialog();
    return;
  }

  // No changes, just close
  forceCloseEditModal();
}

function forceCloseEditModal() {
  document.getElementById('edit-modal').classList.remove('active');
  if (currentEditingNote) sendPresence(null);
  currentEditingNote = null;
  originalEditState = null;
  editingColor = null;
  snapshotLocked = false;
  resetLiveEditState();
  updateCollabBar();
  tryBuildReload(); // a new version was waiting for the editor to close
}

function showUnsavedChangesDialog() {
  // Create a polished confirmation dialog
  const existingDialog = document.getElementById('unsaved-changes-dialog');
  if (existingDialog) existingDialog.remove();

  const returnFocus = rememberFocus();
  const dialog = document.createElement('div');
  dialog.id = 'unsaved-changes-dialog';
  dialog.className = 'modal active';
  dialog._returnFocus = returnFocus;
  dialog.style.cssText = 'z-index: 1001; display: flex; align-items: center; justify-content: center;';
  dialog.innerHTML = `
    <div class="modal-content modal-content--small unsaved-dialog-content" role="alertdialog" aria-modal="true" aria-labelledby="unsaved-dialog-title" tabindex="-1" data-stop>
      <h3 class="unsaved-dialog-title" id="unsaved-dialog-title">${t('share.unsaved_changes')}</h3>
      <p class="unsaved-dialog-text">${t('notes.unsaved_text')}</p>
      <div class="unsaved-dialog-buttons">
        <button class="btn-secondary unsaved-dialog-btn" data-action="closeUnsavedChangesDialog">${t('messages.cancel')}</button>
        <button class="btn-danger unsaved-dialog-btn" data-action="discardChangesAndClose">${t('notes.discard_changes')}</button>
      </div>
    </div>
  `;
  dialog.onclick = (e) => {
    if (e.target.id === 'unsaved-changes-dialog') {
      closeUnsavedChangesDialog();
    }
  };
  document.body.appendChild(dialog);
  focusDialog(dialog);
}

function closeUnsavedChangesDialog() {
  const dialog = document.getElementById('unsaved-changes-dialog');
  if (!dialog) return;
  dialog.remove();
  restoreFocus(dialog._returnFocus);
}

function discardChangesAndClose() {
  closeUnsavedChangesDialog();
  forceCloseEditModal();
}

async function updateNote() {
  if (!currentEditingNote || isUpdatingNote) return;
  isUpdatingNote = true;
  const updateBtn = document.getElementById('update-note-btn');
  setBtnBusy(updateBtn, t('messages.updating'));
  clearTimeout(liveSaveTimer);
  liveSaveTimer = null;

  try {
    // If someone else saved meanwhile, their changes are merged in (see saveEditedNote).
    const outcome = await saveEditedNote({ final: true });
    if (outcome.gone) return;
    if (outcome.ok) {
      const skipped = outcome.result.duplicatesSkipped;
      if (skipped > 0) {
        showToast(
          skipped === 1
            ? t('messages.duplicate_skipped')
            : `${skipped} ${t('messages.duplicates_skipped')}`,
          'info'
        );
      }
      forceCloseEditModal();
      showToast(t('messages.note_updated'), 'success');
    } else if (outcome.status === 409) {
      showToast(t('messages.conflict_reopen'), 'error');
    } else if (outcome.status === 403) {
      showToast(t('messages.session_expired'), 'error');
    } else {
      showToast(t('messages.update_note_failed'), 'error');
    }
  } catch (error) {
    console.error('Failed to update note:', error);
    showToast(t('messages.update_note_failed'), 'error');
  } finally {
    isUpdatingNote = false;
    clearBtnBusy(updateBtn);
  }
}

async function deleteNote() {
  if (!currentEditingNote) return;

  if (!confirm(t('messages.confirm_delete'))) {
    return;
  }

  if (isDeletingNote) return;
  isDeletingNote = true;
  const deleteBtn = document.getElementById('delete-note-btn');
  setBtnBusy(deleteBtn);

  // Capture the id before closing the editor clears currentEditingNote, so the
  // Undo action still knows which note to restore.
  const deletedId = currentEditingNote.id;

  try {
    const response = await apiFetch(`/api/notes/${deletedId}`, {
      method: 'DELETE',
    });

    if (response.ok) {
      forceCloseEditModal();
      applyLocalNoteRemoval(deletedId);
      // Soft-deleted on the server (recoverable). Offer an immediate Undo.
      showToast(t('messages.note_deleted'), 'success', {
        label: t('messages.undo'),
        onClick: () => restoreNote(deletedId)
      });
    } else if (response.status === 403) {
      showToast(t('messages.session_expired'), 'error');
    } else {
      showToast(t('messages.delete_note_failed'), 'error');
    }
  } catch (error) {
    console.error('Failed to delete note:', error);
    showToast(t('messages.delete_note_failed'), 'error');
  } finally {
    isDeletingNote = false;
    clearBtnBusy(deleteBtn);
  }
}

// Restore a soft-deleted note (Undo). The server re-broadcasts it over WebSocket,
// but we also refresh so it reappears even if the socket is down.
async function restoreNote(noteId) {
  try {
    const response = await apiFetch(`/api/notes/${noteId}/restore`, {
      method: 'POST',
    });
    if (response.ok) {
      const data = await response.json();
      if (data.note) applyLocalNoteChange(data.note);
      else { invalidateNotesCache(); loadNotes({ forceRefresh: true }); }
      showToast(t('messages.note_restored'), 'success');
    } else {
      showToast(t('messages.restore_failed'), 'error');
    }
  } catch (error) {
    console.error('Failed to restore note:', error);
    showToast(t('messages.restore_failed'), 'error');
  }
}

async function dismissShare() {
  if (!currentEditingNote) return;

  if (!confirm(t('share.confirm_dismiss'))) {
    return;
  }

  try {
    const response = await apiFetch(`/api/notes/${currentEditingNote.id}/dismiss-share`, {
      method: 'DELETE',
    });

    if (response.ok) {
      const dismissedId = currentEditingNote.id;
      forceCloseEditModal();
      applyLocalNoteRemoval(dismissedId);
    } else if (response.status === 403) {
      showToast(t('messages.session_expired'), 'error');
    }
  } catch (error) {
    console.error('Failed to dismiss share:', error);
  }
}

async function togglePinNote() {
  if (!currentEditingNote) return;

  if (isPinningNote) return;
  isPinningNote = true;
  const pinBtn = document.getElementById('pin-note-btn');
  setBtnBusy(pinBtn);

  try {
    const response = await apiFetch(`/api/notes/${currentEditingNote.id}/pin`, {
      method: 'POST',
    });

    if (response.ok) {
      const data = await response.json();
      // Work from the note as the list holds it now (a WS update may have
      // replaced the object the editor was opened with), not a stale copy.
      const pinnedId = currentEditingNote.id;
      const listed = notes.find(n => n.id === pinnedId);
      currentEditingNote.is_pinned = data.is_pinned;

      // Update pin button icon in modal
      if (pinBtn) {
        pinBtn.textContent = data.is_pinned ? '📍' : '📌'; // 📍 = pinned, 📌 = unpinned
        setIconLabel(pinBtn, data.is_pinned ? t('notes.unpin_title') : t('notes.pin_title'));
      }

      if (listed) applyLocalNoteChange({ ...listed, is_pinned: data.is_pinned });
      showToast(data.is_pinned ? t('messages.note_pinned') : t('messages.note_unpinned'), 'success');
    } else if (response.status === 403) {
      showToast(t('messages.session_expired'), 'error');
    } else {
      showToast(t('messages.pin_note_failed'), 'error');
    }
  } catch (error) {
    console.error('Failed to pin note:', error);
    showToast(t('messages.pin_note_failed'), 'error');
  } finally {
    isPinningNote = false;
    clearBtnBusy(pinBtn);
  }
}

async function toggleArchiveNote() {
  if (!currentEditingNote) return;

  if (isArchivingNote) return;
  isArchivingNote = true;
  const archiveBtn = document.getElementById('archive-note-btn');
  setBtnBusy(archiveBtn);

  const willArchive = currentEditingNote.is_archived ? 0 : 1;

  clearTimeout(liveSaveTimer);
  liveSaveTimer = null;

  try {
    // Archive the note as it currently looks in the editor, so unsaved edits are
    // saved along with it instead of being thrown away.
    const outcome = await saveEditedNote({ final: true, isArchived: willArchive });
    if (outcome.gone) return;
    if (outcome.ok) {
      forceCloseEditModal();
      showToast(willArchive ? t('messages.note_archived') : t('messages.note_unarchived'), 'success');
    } else if (outcome.status === 409) {
      showToast(t('messages.conflict_reopen'), 'error');
    } else if (outcome.status === 403) {
      showToast(t('messages.session_expired'), 'error');
    } else {
      showToast(t('messages.archive_note_failed'), 'error');
    }
  } catch (error) {
    console.error('Failed to archive note:', error);
    showToast(t('messages.archive_note_failed'), 'error');
  } finally {
    isArchivingNote = false;
    clearBtnBusy(archiveBtn);
  }
}

function toggleArchived() {
  showingArchived = !showingArchived;
  showingShared = false;
  document.getElementById('archive-toggle-text').textContent =
    showingArchived ? t('header.show_active') : t('header.show_archive');
  document.getElementById('shared-toggle-text').textContent = t('header.show_shared');
  loadNotes();
}

function toggleShared() {
  showingShared = !showingShared;
  showingArchived = false;
  document.getElementById('shared-toggle-text').textContent =
    showingShared ? t('header.show_all') : t('header.show_shared');
  document.getElementById('archive-toggle-text').textContent = t('header.show_archive');
  loadNotes();
}

// Toggle mobile menu
function toggleMobileMenu() {
  const menuBtn = document.getElementById('mobile-menu-btn');
  const headerActions = document.getElementById('header-actions');

  menuBtn.classList.toggle('active');
  headerActions.classList.toggle('mobile-open');
}

// Debounced search: ask the server (see loadNotes) once typing pauses.
let searchTimeout = null;
let lastSearchQuery = '';
function currentSearchQuery() {
  const input = document.getElementById('search-input');
  return input ? input.value.trim() : '';
}
function searchNotes() {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    const q = currentSearchQuery();
    if (q === lastSearchQuery) return;
    lastSearchQuery = q;
    loadNotes({ forceRefresh: true, showLoading: false });
  }, 250); // Wait 250ms after last keystroke
}

// ===== SHARING FUNCTIONS =====
// State management for sharing
let availableUsers = [];
let originalShares = []; // Shares as they exist on server
let pendingShares = [];  // Current state in the modal (what will be saved)
let shareModalNoteId = null; // Track which note we're sharing

async function openShareModal() {
  if (!currentEditingNote) return;

  shareModalNoteId = currentEditingNote.id;

  // Open the modal immediately with a spinner instead of blocking on the
  // network calls — otherwise the share button feels dead for a few seconds.
  const usersList = document.getElementById('share-users-list');
  if (usersList) usersList.innerHTML = '<div class="spinner" style="margin:24px auto;"></div>';
  document.getElementById('share-modal').classList.add('active');

  try {
    // Load users and current shares in parallel (halves the wait).
    const [usersResponse, sharesResponse] = await Promise.all([
      apiFetch('/api/users'),
      apiFetch(`/api/notes/${shareModalNoteId}/shares`)
    ]);

    if (usersResponse.ok) {
      availableUsers = await usersResponse.json();
    }

    if (sharesResponse.ok) {
      originalShares = await sharesResponse.json();
      // Deep copy to pending shares
      pendingShares = originalShares.map(s => ({
        shared_with_user_id: s.shared_with_user_id,
        username: s.username,
        avatar_color: s.avatar_color,
        permission: s.permission
      }));
    } else {
      originalShares = [];
      pendingShares = [];
    }

    renderShareModal();
    updatePendingChangesIndicator();

    // Setup event delegation for user list clicks
    setupShareModalEventListeners();
  } catch (error) {
    console.error('Failed to load sharing data:', error);
    showToast(t('share.load_error'), 'error');
  }
}

function setupShareModalEventListeners() {
  // Event delegation for user list
  const usersContainer = document.getElementById('share-users-list');
  usersContainer.onclick = function(e) {
    const userItem = e.target.closest('.share-user-item');
    if (userItem) {
      const userId = parseInt(userItem.dataset.userId, 10);
      const username = userItem.dataset.username;
      toggleSharePending(userId, username);
    }
  };

  // Event delegation for current shares
  const sharesContainer = document.getElementById('current-shares-list');
  sharesContainer.onclick = function(e) {
    // Handle remove button click
    const removeBtn = e.target.closest('.share-remove-btn');
    if (removeBtn) {
      const userId = parseInt(removeBtn.dataset.userId, 10);
      removeSharePending(userId);
      return;
    }
  };

  sharesContainer.onchange = function(e) {
    // Handle permission change
    if (e.target.tagName === 'SELECT') {
      const userId = parseInt(e.target.dataset.userId, 10);
      const permission = e.target.value;
      updateSharePermissionPending(userId, permission);
    }
  };
}

function closeShareModal(event) {
  if (event && event.target.id !== 'share-modal') return;
  document.getElementById('share-modal').classList.remove('active');
  resetShareModalState();
}

function cancelShareModal() {
  // Check if there are unsaved changes
  if (hasShareChanges()) {
    if (!confirm(t('share.confirm_discard'))) {
      return;
    }
  }
  document.getElementById('share-modal').classList.remove('active');
  resetShareModalState();
}

function resetShareModalState() {
  shareModalNoteId = null;
  originalShares = [];
  pendingShares = [];
  availableUsers = [];
}

function hasShareChanges() {
  if (originalShares.length !== pendingShares.length) return true;

  for (const pending of pendingShares) {
    const original = originalShares.find(o => o.shared_with_user_id === pending.shared_with_user_id);
    if (!original) return true; // New share
    if (original.permission !== pending.permission) return true; // Permission changed
  }

  for (const original of originalShares) {
    const pending = pendingShares.find(p => p.shared_with_user_id === original.shared_with_user_id);
    if (!pending) return true; // Share removed
  }

  return false;
}

function updatePendingChangesIndicator() {
  const indicator = document.getElementById('share-pending-changes');
  const saveBtn = document.getElementById('save-shares-btn');

  if (hasShareChanges()) {
    indicator.style.display = 'flex';
    saveBtn.disabled = false;
    saveBtn.classList.add('btn-primary');
    saveBtn.classList.remove('btn-secondary');
  } else {
    indicator.style.display = 'none';
    saveBtn.disabled = false;
    saveBtn.classList.remove('btn-primary');
    saveBtn.classList.add('btn-secondary');
  }
}

function renderShareModal() {
  const usersContainer = document.getElementById('share-users-list');
  const sharesContainer = document.getElementById('current-shares-list');
  const sharesSection = document.getElementById('current-shares-section');

  // Render available users with data attributes (no inline onclick - XSS safe)
  usersContainer.innerHTML = availableUsers.map(user => {
    const isPending = pendingShares.some(s => s.shared_with_user_id === user.id);
    const wasOriginal = originalShares.some(s => s.shared_with_user_id === user.id);
    const initials = user.username.substring(0, 2).toUpperCase();
    const avatarColor = user.avatar_color || '#1a73e8';

    // Determine visual state
    let stateClass = '';
    if (isPending && !wasOriginal) {
      stateClass = 'pending-add'; // Will be added
    } else if (!isPending && wasOriginal) {
      stateClass = 'pending-remove'; // Will be removed
    } else if (isPending) {
      stateClass = 'shared'; // Already shared
    }

    return `
      <div class="share-user-item ${stateClass}"
           data-user-id="${user.id}"
           data-username="${escapeHtml(user.username)}">
        <div class="profile-initials-small" style="background-color: ${avatarColor};">${escapeHtml(initials)}</div>
        <span class="username">${escapeHtml(user.username)}</span>
        ${isPending ? '<span class="share-check">✓</span>' : ''}
      </div>
    `;
  }).join('');

  // Render current/pending shares
  if (pendingShares.length > 0) {
    sharesSection.style.display = 'block';
    sharesContainer.innerHTML = pendingShares.map(share => {
      const initials = share.username.substring(0, 2).toUpperCase();
      const avatarColor = share.avatar_color || '#1a73e8';
      const isNew = !originalShares.some(o => o.shared_with_user_id === share.shared_with_user_id);

      return `
        <div class="current-share-item ${isNew ? 'pending-add' : ''}">
          <div class="profile-initials-small" style="background-color: ${avatarColor};">${escapeHtml(initials)}</div>
          <span class="username">${escapeHtml(share.username)}</span>
          <select data-user-id="${share.shared_with_user_id}">
            <option value="view" ${share.permission === 'view' ? 'selected' : ''}>${t('share.can_view')}</option>
            <option value="edit" ${share.permission === 'edit' ? 'selected' : ''}>${t('share.can_edit')}</option>
          </select>
          <button class="btn-icon share-remove-btn" data-user-id="${share.shared_with_user_id}" title="${t('share.remove')}" aria-label="${t('share.remove')}">✕</button>
        </div>
      `;
    }).join('');
  } else {
    sharesSection.style.display = 'none';
    sharesContainer.innerHTML = '';
  }
}

function toggleSharePending(userId, username) {
  const existingIndex = pendingShares.findIndex(s => s.shared_with_user_id === userId);

  if (existingIndex >= 0) {
    // Remove from pending
    pendingShares.splice(existingIndex, 1);
  } else {
    // Add to pending with default permission
    const user = availableUsers.find(u => u.id === userId);
    pendingShares.push({
      shared_with_user_id: userId,
      username: username,
      avatar_color: user?.avatar_color || '#1a73e8',
      permission: 'view'
    });
  }

  renderShareModal();
  updatePendingChangesIndicator();
}

function removeSharePending(userId) {
  pendingShares = pendingShares.filter(s => s.shared_with_user_id !== userId);
  renderShareModal();
  updatePendingChangesIndicator();
}

function updateSharePermissionPending(userId, permission) {
  const share = pendingShares.find(s => s.shared_with_user_id === userId);
  if (share) {
    share.permission = permission;
  }
  updatePendingChangesIndicator();
}

async function saveShares() {
  if (!shareModalNoteId) return;

  const saveBtn = document.getElementById('save-shares-btn');
  const originalBtnText = saveBtn.textContent;
  saveBtn.textContent = t('messages.saving');
  saveBtn.disabled = true;

  try {
    // Determine what to add, remove, and update
    const toAdd = pendingShares.filter(p =>
      !originalShares.some(o => o.shared_with_user_id === p.shared_with_user_id)
    );
    const toRemove = originalShares.filter(o =>
      !pendingShares.some(p => p.shared_with_user_id === o.shared_with_user_id)
    );
    const toUpdate = pendingShares.filter(p => {
      const original = originalShares.find(o => o.shared_with_user_id === p.shared_with_user_id);
      return original && original.permission !== p.permission;
    });

    let successCount = 0;
    let errorCount = 0;

    // Process additions and updates
    for (const share of [...toAdd, ...toUpdate]) {
      try {
        const response = await apiFetch(`/api/notes/${shareModalNoteId}/share`, {
          method: 'POST',
          body: JSON.stringify({
            userId: share.shared_with_user_id,
            permission: share.permission
          })
        });

        if (response.ok) {
          successCount++;
        } else {
          errorCount++;
        }
      } catch (error) {
        console.error('Failed to save share:', error);
        errorCount++;
      }
    }

    // Process removals
    for (const share of toRemove) {
      try {
        const response = await apiFetch(`/api/notes/${shareModalNoteId}/share/${share.shared_with_user_id}`, {
          method: 'DELETE',
        });

        if (response.ok) {
          successCount++;
        } else {
          errorCount++;
        }
      } catch (error) {
        console.error('Failed to remove share:', error);
        errorCount++;
      }
    }

    // Show result and close modal
    if (errorCount === 0) {
      const totalChanges = toAdd.length + toRemove.length + toUpdate.length;
      if (totalChanges > 0) {
        showToast(t('share.shares_saved'), 'success');
      }
      document.getElementById('share-modal').classList.remove('active');
      resetShareModalState();
      // Invalidate the cache first, otherwise loadNotes() serves the stale
      // share_count badge from cache until the TTL expires.
      invalidateNotesCache();
      loadNotes();
    } else {
      showToast(`${errorCount} ${t('share.save_errors')}`, 'error');
      // Reload shares to get current state
      const sharesResponse = await apiFetch(`/api/notes/${shareModalNoteId}/shares`);
      if (sharesResponse.ok) {
        originalShares = await sharesResponse.json();
        pendingShares = originalShares.map(s => ({
          shared_with_user_id: s.shared_with_user_id,
          username: s.username,
          avatar_color: s.avatar_color,
          permission: s.permission
        }));
        renderShareModal();
        updatePendingChangesIndicator();
      }
    }
  } catch (error) {
    console.error('Failed to save shares:', error);
    showToast(t('share.save_error'), 'error');
  } finally {
    saveBtn.textContent = originalBtnText;
    saveBtn.disabled = false;
  }
}

// Toast notification system
function showToast(message, type = 'info', action = null) {
  // Remove existing toast if any
  const existingToast = document.querySelector('.toast-notification');
  if (existingToast) {
    existingToast.remove();
  }

  const toast = document.createElement('div');
  toast.className = `toast-notification toast-${type}`;

  // Message text (kept as textContent so it can never inject markup)
  const msgSpan = document.createElement('span');
  msgSpan.className = 'toast-message';
  msgSpan.textContent = message;
  toast.appendChild(msgSpan);

  // Optional action button (e.g. "Ångra"). An action toast stays up longer so
  // there's time to react, and dismisses as soon as the action is taken.
  let dismissAfter = 3000;
  if (action && action.label && typeof action.onClick === 'function') {
    dismissAfter = action.duration || 7000;
    const btn = document.createElement('button');
    btn.className = 'toast-action';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      hide();
      action.onClick();
    });
    toast.appendChild(btn);
  }

  document.body.appendChild(toast);

  // Trigger animation
  requestAnimationFrame(() => {
    toast.classList.add('show');
  });

  let hidden = false;
  function hide() {
    if (hidden) return;
    hidden = true;
    clearTimeout(timer);
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }

  const timer = setTimeout(hide, dismissAfter);
}

// Put a button into a busy state (disabled + optional "working…" label) and
// restore it afterwards. For icon buttons omit busyText to keep the icon.
function setBtnBusy(btn, busyText) {
  if (!btn) return;
  if (busyText) {
    btn.dataset.originalText = btn.textContent;
    btn.textContent = busyText;
  }
  btn.disabled = true;
  btn.classList.add('btn-busy');
}

function clearBtnBusy(btn) {
  if (!btn) return;
  if (btn.dataset.originalText !== undefined) {
    btn.textContent = btn.dataset.originalText;
    delete btn.dataset.originalText;
  }
  btn.disabled = false;
  btn.classList.remove('btn-busy');
}

// ===== CHECKLIST FUNCTIONS =====
// One implementation for both editors: 'new' (new-note form) and 'edit' (edit modal).
const CHECKLIST_CONTEXTS = {
  new: {
    container: 'checklist-container', content: 'new-note-content',
    toggle: 'checklist-toggle', items: 'checklist-items', removeAction: 'removeChecklistItem'
  },
  edit: {
    container: 'edit-checklist-container', content: 'edit-note-content',
    toggle: 'edit-checklist-toggle', items: 'edit-checklist-items', removeAction: 'removeEditChecklistItem'
  }
};

function createChecklistRow(ctx, text = '') {
  const row = document.createElement('div');
  row.className = 'checklist-item';
  row.innerHTML = `
    <input type="checkbox">
    <input type="text" value="${escapeHtml(text)}" placeholder="${t('notes.list_item_placeholder')}">
    <button data-action="${CHECKLIST_CONTEXTS[ctx].removeAction}">×</button>
  `;
  return row;
}

function toggleChecklist(ctx) {
  const c = CHECKLIST_CONTEXTS[ctx];
  const container = document.getElementById(c.container);
  const contentArea = document.getElementById(c.content);
  const toggle = document.getElementById(c.toggle);
  const itemsContainer = document.getElementById(c.items);
  const isActive = ctx === 'new' ? isChecklistMode : container.style.display !== 'none';

  if (!isActive) {
    // Switching TO checklist mode
    const existingContent = contentArea.value.trim();

    // Warn user if converting existing text to checklist
    if (existingContent && itemsContainer.children.length === 0) {
      if (!confirm(t('notes.confirm_convert_checklist'))) return;
    }

    if (ctx === 'new') isChecklistMode = true;
    container.style.display = 'block';
    contentArea.style.display = 'none';
    toggle.textContent = '☑';

    if (existingContent && itemsContainer.children.length === 0) {
      // Convert existing text content (one item per line) to checklist items
      existingContent.split('\n')
        .filter(line => line.trim() !== '')
        .forEach(line => itemsContainer.appendChild(createChecklistRow(ctx, line.trim())));
      // Clear the textarea since content is now in checklist
      contentArea.value = '';
    } else if (itemsContainer.children.length === 0) {
      // No existing content, add empty checklist item
      addChecklistItem(ctx);
    }
  } else {
    // Switching FROM checklist mode back to text: convert items back to text
    const items = [];
    itemsContainer.querySelectorAll('.checklist-item').forEach(item => {
      const textInput = item.querySelector('input[type="text"]');
      if (textInput && textInput.value.trim()) {
        items.push(textInput.value.trim());
      }
    });

    // If there are checklist items and no text content, convert them to text
    if (items.length > 0 && !contentArea.value.trim()) {
      contentArea.value = items.join('\n');
    }

    itemsContainer.innerHTML = '';
    if (ctx === 'new') isChecklistMode = false;
    container.style.display = 'none';
    contentArea.style.display = 'block';
    toggle.textContent = '☐';
  }
}

function addChecklistItem(ctx) {
  const row = createChecklistRow(ctx);
  document.getElementById(CHECKLIST_CONTEXTS[ctx].items).appendChild(row);
  row.querySelector('input[type="text"]').focus();
}

// Takes the clicked button, not an index: indexes baked in at render time go
// stale as soon as one row is removed, so the wrong row got deleted.
function removeChecklistItem(button) {
  const row = button.closest('.checklist-item');
  if (row) row.remove();
}
function getChecklistItems(containerId) {
  const container = document.getElementById(containerId);
  const items = [];

  container.querySelectorAll('.checklist-item').forEach(item => {
    const textInput = item.querySelector('input[type="text"]');
    const text = textInput.value.trim();
    if (!text) return;

    if (item.dataset.header === 'true') {
      items.push({ text, checked: false, isHeader: true });
      return;
    }

    const checkbox = item.querySelector('input[type="checkbox"]');
    const entry = { text, checked: checkbox ? checkbox.checked : false };
    const conf = parseInt(item.dataset.confidence, 10);
    if (Number.isInteger(conf) && conf >= 1 && conf <= 10) {
      entry.confidence = conf;
    }
    items.push(entry);
  });

  return items;
}

// Header items get `isHeader: true` from the backend. Legacy notes (created
// before that flag existed) are detected by their "── X ──" text pattern.
function isHeaderItem(item) {
  return item.isHeader === true || /^── .+ ──$/.test(item.text || '');
}

function confidenceBadgeHTML(confidence) {
  if (!Number.isInteger(confidence) || confidence < 1 || confidence > 10) return '';
  return `<span class="confidence-badge confidence-${confidence}" title="${t('import.confidence')}: ${confidence}/10">${confidence}</span>`;
}

// ===== COLOR PICKER =====
function setupColorPickers() {
  // Handle color picker toggle buttons
  document.querySelectorAll('.color-picker > .btn-icon').forEach(toggleBtn => {
    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const colorPicker = toggleBtn.closest('.color-picker');

      // Close all other color pickers
      document.querySelectorAll('.color-picker').forEach(picker => {
        if (picker !== colorPicker) {
          picker.classList.remove('active');
        }
      });

      // Toggle this color picker
      colorPicker.classList.toggle('active');
    });
  });

  // Handle color button clicks
  document.querySelectorAll('.color-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const color = btn.getAttribute('data-color');

      if (btn.classList.contains('edit-color-btn')) {
        // Only remembered in editingColor; the note itself is updated on save
        if (currentEditingNote && (!currentEditingNote.isShared || currentEditingNote.permission === 'edit')) {
          editingColor = color;
          document.getElementById('modal-content').style.backgroundColor = getThemeAwareColor(color);
        }
      } else {
        selectedColor = color;
        document.getElementById('new-note-form').style.backgroundColor = getThemeAwareColor(color);
      }

      // Close the color picker after selecting a color
      btn.closest('.color-picker').classList.remove('active');
    });
  });

  // Close color pickers when clicking outside
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.color-picker')) {
      document.querySelectorAll('.color-picker').forEach(picker => {
        picker.classList.remove('active');
      });
    }
  });
}

// ===== IMPORT FUNCTIONS =====
let selectedImportFile = null;

function openImportModal() {
  // Close profile modal if it's open to prevent z-index layering issues
  document.getElementById('profile-modal').classList.remove('active');

  document.getElementById('import-modal').classList.add('active');
  selectedImportFile = null;
  document.getElementById('import-file-name').textContent = '';
  document.getElementById('import-button').disabled = true;
  document.getElementById('import-instructions').style.display = 'block';
  document.getElementById('import-progress').style.display = 'none';
  document.getElementById('import-results').style.display = 'none';
}

function closeImportModal(event) {
  if (event && event.target.id !== 'import-modal') return;
  document.getElementById('import-modal').classList.remove('active');
  selectedImportFile = null;
}

function handleImportFile() {
  const fileInput = document.getElementById('import-file-input');
  const file = fileInput.files[0];

  if (file) {
    if (!file.name.endsWith('.zip')) {
      showToast(t('import.select_zip'), 'error');
      return;
    }

    selectedImportFile = file;
    document.getElementById('import-file-name').textContent = `${t('import.selected_file')}: ${file.name} (${formatFileSize(file.size)})`;
    document.getElementById('import-button').disabled = false;
  }
}

async function startImport() {
  if (!selectedImportFile) return;

  // Show upload progress
  document.getElementById('import-instructions').style.display = 'none';
  document.getElementById('import-progress').style.display = 'block';
  document.getElementById('import-processing').style.display = 'none';
  document.getElementById('import-button').disabled = true;

  const formData = new FormData();
  formData.append('zipfile', selectedImportFile);

  try {
    updateImportProgress(0, t('messages.import_uploading'));

    const xhr = new XMLHttpRequest();

    // Upload progress (0-100%)
    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable) {
        const percent = (e.loaded / e.total) * 100;
        updateImportProgress(percent, t('messages.import_uploading'));
      }
    });

    // When upload is complete, show processing state
    xhr.upload.addEventListener('load', () => {
      // Upload done, now server is processing
      document.getElementById('import-progress').style.display = 'none';
      document.getElementById('import-processing').style.display = 'block';
      document.getElementById('import-processing-status').textContent = t('messages.import_processing');
    });

    // When server responds
    xhr.addEventListener('load', () => {
      // The server always returns JSON, but a reverse proxy can return an HTML
      // error page (502/504) — parse defensively so a non-JSON body shows an
      // error toast instead of leaving the spinner up forever.
      let payload = null;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch (e) {
        payload = null;
      }

      document.getElementById('import-processing').style.display = 'none';

      if (xhr.status === 200 && payload) {
        // Hide processing, show results
        showImportResults(payload);
        loadNotes();
      } else {
        const message = (payload && (payload.message || payload.error)) || `HTTP ${xhr.status}`;
        showToast(`${t('messages.import_failed')}: ${message}`, 'error');
        document.getElementById('import-instructions').style.display = 'block';
        document.getElementById('import-button').disabled = false;
      }
    });

    xhr.addEventListener('error', () => {
      document.getElementById('import-processing').style.display = 'none';
      showToast(t('import.network_error'), 'error');
      document.getElementById('import-instructions').style.display = 'block';
      document.getElementById('import-button').disabled = false;
    });

    xhr.withCredentials = true; // Include session cookies
    xhr.open('POST', '/api/import/keep');
    if (csrfToken) xhr.setRequestHeader('CSRF-Token', csrfToken);
    xhr.send(formData);

  } catch (error) {
    console.error('Import error:', error);
    showToast(t('import.error'), 'error');
    document.getElementById('import-instructions').style.display = 'block';
    document.getElementById('import-progress').style.display = 'none';
    document.getElementById('import-processing').style.display = 'none';
    document.getElementById('import-button').disabled = false;
  }
}

function updateImportProgress(percent, status) {
  document.getElementById('import-progress-bar').style.width = percent + '%';
  document.getElementById('import-status').textContent = status;
}

function showImportResults(result) {
  document.getElementById('import-progress').style.display = 'none';
  document.getElementById('import-results').style.display = 'block';

  const stats = result.stats;
  const statsHtml = `
    <p><strong>✅ ${t('import.imported_notes')}:</strong> ${result.imported}</p>
    <p><strong>📝 ${t('import.total_from_keep')}:</strong> ${stats.totalNotes}</p>
    <p><strong>☑️ ${t('import.checklists')}:</strong> ${stats.checklistNotes}</p>
    <p><strong>📎 ${t('import.attachments')}:</strong> ${stats.attachments}</p>
    ${stats.missingAttachments > 0 ? `<p><strong>⚠️ ${t('import.missing_attachments')}:</strong> ${stats.missingAttachments}</p>` : ''}
    ${result.failed > 0 ? `<p style="color: #d93025;"><strong>❌ ${t('import.failed')}:</strong> ${result.failed}</p>` : ''}
  `;

  document.getElementById('import-stats').innerHTML = statsHtml;

  if (stats.errors && stats.errors.length > 0) {
    const errorsDiv = document.getElementById('import-errors');
    errorsDiv.style.display = 'block';
    errorsDiv.innerHTML = `<strong>${t('import.warnings_errors')}:</strong><ul style="margin: 8px 0 0 20px;">` +
      stats.errors.slice(0, 10).map(e => `<li>${escapeHtml(e.file || e.note || t('import.unknown'))}: ${escapeHtml(e.error)}</li>`).join('') +
      (stats.errors.length > 10 ? `<li>... ${t('import.and')} ${stats.errors.length - 10} ${t('import.more')}</li>` : '') +
      '</ul>';
  }
}

function formatFileSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

// ===== EXPORT FUNCTIONS =====
async function exportBackup() {
  if (!confirm(t('messages.confirm_export'))) {
    return;
  }

  const exportBtn = document.querySelector('button[data-action="exportBackup"]');
  setBtnBusy(exportBtn);
  showToast(t('messages.export_preparing'), 'info');

  try {
    const response = await apiFetch('/api/backup/export', {
      method: 'GET',
    });

    if (response.ok) {
      // Get filename from Content-Disposition header or use default
      const disposition = response.headers.get('Content-Disposition');
      let filename = 'kreep-backup.zip';
      if (disposition && disposition.includes('filename=')) {
        const matches = /filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/.exec(disposition);
        if (matches != null && matches[1]) {
          filename = matches[1].replace(/['"]/g, '');
        }
      }

      // Create download link
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      showToast(t('messages.export_success'), 'success');
    } else if (response.status === 403) {
      showToast(t('messages.session_expired'), 'error');
    } else {
      throw new Error('Export failed');
    }
  } catch (error) {
    console.error('Export error:', error);
    showToast(t('messages.export_failed_login'), 'error');
  } finally {
    clearBtnBusy(exportBtn);
  }
}

// ===== UTILITY =====
function escapeHtml(text) {
  if (typeof text !== 'string') return '';
  // Also escapes quotes: the result is used inside attribute values
  // (value="${escapeHtml(...)}"), where a bare " would truncate the text.
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Convert URLs in text to clickable links
function linkify(text) {
  if (typeof text !== 'string') return '';

  // First escape HTML to prevent XSS
  let escaped = escapeHtml(text);

  // Regex to match URLs in the already-escaped text.
  // Matches: http://..., https://..., www....
  // A bare "&" only occurs as part of an entity, so the URL may contain "&amp;"
  // (query strings) but stops before any other entity such as &quot; / &#39; /
  // &lt; / &gt;, keeping surrounding quotes and brackets out of the link.
  const urlRegex = /(?:(?:https?:\/\/)|(?:www\.))(?:[^\s<>&]|&amp;)+/gi;

  // Replace URLs with clickable links
  escaped = escaped.replace(urlRegex, (url) => {
    // Add protocol if missing (for www. links)
    let href = url;
    if (url.startsWith('www.')) {
      href = 'https://' + url;
    }

    // Security: target="_blank" opens in new tab
    // rel="noopener noreferrer" prevents tab-nabbing and tracking
    return `<a href="${href}" target="_blank" rel="noopener noreferrer">${url}</a>`;
  });

  return escaped;
}

// Enter key handling: Enter in any field of an auth form submits that form
const ENTER_SUBMITS = {
  'login-username': () => login(),
  'login-password': () => login(),
  'register-username': () => register(),
  'register-email': () => register(),
  'register-password': () => register(),
  'register-password-confirm': () => register(),
  'forgot-password-input': () => requestPasswordReset(),
  'reset-password-new': () => resetPassword(),
  'reset-password-confirm': () => resetPassword()
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing && ENTER_SUBMITS[e.target.id]) {
    ENTER_SUBMITS[e.target.id]();
  }
  if (e.key === 'Escape') {
    closeTopmostModal();
  }
});

// ===== DIALOG FOCUS =====
// When a modal opens, focus moves into it; when it closes, focus returns to
// the element that opened it. Done by watching the 'active' class so every
// open/close path (buttons, backdrop, Escape, saving) is covered.
function rememberFocus() {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  return { el, noteId: el.dataset ? el.dataset.noteId : undefined };
}

function restoreFocus(saved) {
  if (!saved) return;
  let target = saved.el;
  // A card that was re-rendered while the modal was open is a new element
  if (!target.isConnected && saved.noteId) {
    target = document.querySelector(`.note-card[data-note-id="${saved.noteId}"]`);
  }
  if (target && target.isConnected) target.focus({ preventScroll: true });
}

function focusDialog(modal) {
  const target = modal.querySelector('.modal-content') || modal;
  target.focus({ preventScroll: true });
}

function setupDialogFocus() {
  document.querySelectorAll('.modal, .image-modal').forEach(modal => {
    let saved = null;
    let wasOpen = modal.classList.contains('active');
    new MutationObserver(() => {
      const isOpen = modal.classList.contains('active');
      if (isOpen === wasOpen) return;
      wasOpen = isOpen;
      if (isOpen) {
        saved = rememberFocus();
        focusDialog(modal);
      } else {
        restoreFocus(saved);
        saved = null;
      }
    }).observe(modal, { attributes: true, attributeFilter: ['class'] });
  });
}

// Escape closes only the topmost layer, through the same functions the close
// buttons use (so unsaved-changes / pending-share checks still apply).
function closeTopmostModal() {
  const isOpen = (id) => document.getElementById(id)?.classList.contains('active');
  if (isOpen('image-modal')) closeImageModal();
  else if (document.getElementById('unsaved-changes-dialog')) closeUnsavedChangesDialog();
  else if (isOpen('share-modal')) cancelShareModal();
  else if (isOpen('import-modal')) closeImportModal();
  else if (isOpen('profile-modal')) closeProfileModal();
  else if (isOpen('edit-modal')) closeEditModal();
}

// ===== IMAGE HANDLING =====

// Image upload progress UI (shared by new-note and edit handlers).
// prefix is 'new-note' or 'edit-note', matching the element ids in index.html.
function showImageUploadProgress(prefix, total) {
  const wrap = document.getElementById(`${prefix}-image-progress`);
  if (!wrap) return;
  wrap.classList.remove('hidden');
  updateImageUploadProgress(prefix, 0, total);
}

function updateImageUploadProgress(prefix, completed, total) {
  const bar = document.getElementById(`${prefix}-image-progress-bar`);
  const text = document.getElementById(`${prefix}-image-progress-text`);
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  if (bar) bar.style.width = `${percent}%`;
  if (text) text.textContent = `${t('images.uploading')} ${Math.min(completed + 1, total)}/${total}…`;
}

function hideImageUploadProgress(prefix) {
  const wrap = document.getElementById(`${prefix}-image-progress`);
  if (wrap) wrap.classList.add('hidden');
}

// Shared upload path for note images, used by both the file pickers and
// clipboard paste. context is 'new' (new-note form) or 'edit' (edit modal).
async function uploadNoteImages(files, context) {
  const isEdit = context === 'edit';
  const prefix = isEdit ? 'edit-note' : 'new-note';
  const images = isEdit ? editNoteImages : newNoteImages;

  if (files.length === 0) return;

  const remainingSlots = maxImagesPerNote - images.length;
  if (files.length > remainingSlots) {
    showToast(`${t('images.too_many')}: ${remainingSlots} (${t('images.max_per_note')}: ${maxImagesPerNote})`, 'error');
    return;
  }

  showImageUploadProgress(prefix, files.length);
  let uploaded = 0;
  try {
    for (const file of files) {
      // Validate file size (10MB max)
      if (file.size > 10 * 1024 * 1024) {
        showToast(`${file.name}: ${t('images.too_large')}`, 'error');
        continue;
      }

      updateImageUploadProgress(prefix, uploaded, files.length);

      // Upload image
      const formData = new FormData();
      formData.append('image', file);

      const response = await apiFetch('/api/notes/image', {
        method: 'POST',
        body: formData
      });

      if (response.ok) {
        const data = await response.json();
        images.push(data.filename);
        uploaded++;
        updateImageUploadProgress(prefix, uploaded, files.length);
      } else if (response.status === 403) {
        showToast(t('messages.session_expired'), 'error');
        return;
      } else {
        throw new Error('Failed to upload image');
      }
    }

    // Show images container and render previews
    if (images.length > 0) {
      if (isEdit) {
        document.getElementById('edit-images-container').style.display = 'block';
        const canEdit = !currentEditingNote || !currentEditingNote.isShared || currentEditingNote.permission === 'edit';
        renderImagePreview('edit-images-preview', editNoteImages, canEdit);
        scheduleLiveSave(); // the upload finished long after the click that started it
      } else {
        document.getElementById('images-container').style.display = 'block';
        renderImagePreview('images-preview', newNoteImages, true);
      }
    }
  } catch (error) {
    console.error('Failed to upload images:', error);
    showToast(t('images.upload_failed'), 'error');
  } finally {
    hideImageUploadProgress(prefix);
  }
}

// Handle new note image selection
async function handleNewNoteImageSelect() {
  const input = document.getElementById('new-note-image-input');
  await uploadNoteImages(Array.from(input.files), 'new');
  input.value = '';
}

// Handle edit note image selection
async function handleEditNoteImageSelect() {
  const input = document.getElementById('edit-note-image-input');
  await uploadNoteImages(Array.from(input.files), 'edit');
  input.value = '';
}

// Clipboard paste: upload images pasted into the new-note form or edit modal
// (e.g. a screenshot copied to the clipboard). Plain-text pastes are untouched.
function handleNotePaste(event, context) {
  const files = Array.from(event.clipboardData?.files || [])
    .filter((file) => file.type.startsWith('image/'));
  if (files.length === 0) return;

  if (context === 'edit') {
    if (!currentEditingNote) return; // no note open in the modal
    if (currentEditingNote.isShared && currentEditingNote.permission !== 'edit') {
      return; // read-only shared note
    }
  }

  event.preventDefault(); // don't paste the image's filename as text
  uploadNoteImages(files, context);
}

// Render image preview
// Map a preview container to its active/removed image arrays.
function imageArraysFor(containerId) {
  if (containerId === 'images-preview') {
    return { active: newNoteImages, removed: newNoteRemovedImages, containerEl: 'images-container' };
  }
  return { active: editNoteImages, removed: editNoteRemovedImages, containerEl: 'edit-images-container' };
}

function renderImagePreview(containerId, images, canRemove) {
  const container = document.getElementById(containerId);
  const { removed } = imageArraysFor(containerId);
  const imagesJson = JSON.stringify(images).replace(/'/g, '&#39;').replace(/"/g, '&quot;');
  container.setAttribute('data-images', imagesJson);

  // Active images: clickable, with a ✕ to mark for removal.
  const activeHtml = images.map((img, index) => `
    <div class="image-preview-item">
      <img src="/api/notes/image/${img}" alt="${t('notes.image_preview_alt')}" loading="lazy" role="button" tabindex="0" data-action="openImageModal" data-arg="${img}">
      ${canRemove ? `<button class="remove-image" data-action="removeImage" data-container="${containerId}" data-index="${index}" aria-label="${t('messages.remove_image')}">✕</button>` : ''}
    </div>
  `).join('');

  // Images pending removal: dimmed, with an Undo overlay so a mis-tap is reversible.
  const removedHtml = (canRemove ? removed : []).map((img, index) => `
    <div class="image-preview-item image-preview-item--removed">
      <img src="/api/notes/image/${img}" alt="${t('notes.image_preview_alt')}" loading="lazy">
      <button class="restore-image" data-action="restoreImageRemoval" data-container="${containerId}" data-index="${index}">↺ ${t('messages.undo')}</button>
    </div>
  `).join('');

  container.innerHTML = activeHtml + removedHtml;
}

// Mark an active image for removal (does not delete yet — see save handlers).
function removeImage(containerId, index) {
  const { active, removed, containerEl } = imageArraysFor(containerId);
  if (index < 0 || index >= active.length) return;
  removed.push(active[index]);
  active.splice(index, 1);
  rerenderPreview(containerId);
  // Keep the container visible while there are removed items to undo.
  if (active.length === 0 && removed.length === 0) {
    document.getElementById(containerEl).style.display = 'none';
  }
}

// Undo a pending removal, moving the image back to the active list.
function restoreImageRemoval(containerId, index) {
  const { active, removed } = imageArraysFor(containerId);
  if (index < 0 || index >= removed.length) return;
  active.push(removed[index]);
  removed.splice(index, 1);
  rerenderPreview(containerId);
}

// Re-render a preview using the right "can edit" flag for its container.
function rerenderPreview(containerId) {
  const { active } = imageArraysFor(containerId);
  if (containerId === 'images-preview') {
    renderImagePreview('images-preview', active, true);
  } else {
    const canEdit = !currentEditingNote || !currentEditingNote.isShared || currentEditingNote.permission === 'edit';
    renderImagePreview('edit-images-preview', active, canEdit);
  }
}

// Image modal state for navigation
let imageModalImages = [];
let imageModalIndex = 0;

// Open image modal for full view
function openImageModal(filename, noteImages) {
  const modal = document.getElementById('image-modal');
  const img = document.getElementById('image-modal-img');
  const counter = document.getElementById('image-modal-counter');

  // Set up navigation if multiple images
  if (noteImages && noteImages.length > 1) {
    imageModalImages = noteImages;
    imageModalIndex = noteImages.indexOf(filename);
    modal.classList.add('has-nav');
    counter.textContent = `${imageModalIndex + 1} / ${noteImages.length}`;
  } else {
    imageModalImages = [];
    imageModalIndex = 0;
    modal.classList.remove('has-nav');
  }

  img.src = `/api/notes/image/${filename}`;
  modal.classList.add('active');
  document.body.style.overflow = 'hidden';
}

// Navigate between images in modal
function navigateImage(direction) {
  if (imageModalImages.length === 0) return;
  imageModalIndex = (imageModalIndex + direction + imageModalImages.length) % imageModalImages.length;
  const img = document.getElementById('image-modal-img');
  const counter = document.getElementById('image-modal-counter');
  img.src = `/api/notes/image/${imageModalImages[imageModalIndex]}`;
  counter.textContent = `${imageModalIndex + 1} / ${imageModalImages.length}`;
}

// Close image modal
function closeImageModal() {
  const modal = document.getElementById('image-modal');
  modal.classList.remove('active');
  modal.classList.remove('has-nav');
  document.body.style.overflow = '';
  imageModalImages = [];
  imageModalIndex = 0;
}

// Keyboard support for image modal
document.addEventListener('keydown', function(e) {
  const modal = document.getElementById('image-modal');
  if (!modal.classList.contains('active')) return;

  if (e.key === 'ArrowLeft') {
    navigateImage(-1);
  } else if (e.key === 'ArrowRight') {
    navigateImage(1);
  }
});
