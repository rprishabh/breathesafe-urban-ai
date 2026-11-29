import { UI_LABELS } from './config.js';
import { SUPPORTED_LANGUAGES } from './constants.js';

let activeSpeech = false;

/**
 * Announces a concise message to screen readers via the polite live region.
 * @param {HTMLElement|null} announcerEl Live region element (`aria-live="polite"`).
 * @param {string} message Message to announce.
 * @returns {void}
 */
export function announcePolite(announcerEl, message) {
  if (!announcerEl || !message) {
    return;
  }
  announcerEl.textContent = '';
  requestAnimationFrame(() => {
    announcerEl.textContent = message;
  });
}

/**
 * Updates panel visibility and selection attributes for a single tab node.
 * @param {HTMLElement} tab Tab element.
 * @param {boolean} isSelected Whether tab is active.
 * @returns {void}
 */
function syncTabPanelState(tab, isSelected) {
  tab.setAttribute('aria-selected', isSelected ? 'true' : 'false');
  tab.setAttribute('tabindex', isSelected ? '0' : '-1');
  const panelId = tab.getAttribute('aria-controls');
  const panel = panelId ? document.getElementById(panelId) : null;
  if (panel) {
    panel.hidden = !isSelected;
  }
}

/**
 * Activates a WAI-ARIA tab and displays its matching tabpanel cleanly.
 * @param {HTMLElement} tablistEl Parent `[role="tablist"]` container.
 * @param {HTMLElement} targetTab Tab button to activate.
 * @param {boolean} [moveFocus=false] Whether to move keyboard focus to targetTab.
 * @returns {string} Activated panel ID.
 */
export function activateAriaTab(tablistEl, targetTab, moveFocus = false) {
  if (!tablistEl || !targetTab) {
    return '';
  }
  for (const tab of tablistEl.querySelectorAll('[role="tab"]')) {
    syncTabPanelState(tab, tab === targetTab);
  }
  if (moveFocus) {
    targetTab.focus();
  }
  return targetTab.getAttribute('aria-controls') || '';
}

/**
 * Computes next tab index for WAI-ARIA ArrowLeft/ArrowRight/Home/End keyboard navigation.
 * @param {number} currentIndex Current focused tab index.
 * @param {number} totalTabs Total number of tabs.
 * @param {string} key KeyboardEvent.key value.
 * @returns {number|null} Target index or null if key is unhandled.
 */
export function getNextTabIndex(currentIndex, totalTabs, key) {
  if (totalTabs <= 0) {
    return null;
  }
  const keyMap = {
    ArrowRight: (currentIndex + 1) % totalTabs,
    ArrowLeft: (currentIndex - 1 + totalTabs) % totalTabs,
    Home: 0,
    End: totalTabs - 1,
  };
  return Object.hasOwn(keyMap, key) ? keyMap[key] : null;
}

/**
 * Handles keydown events on a WAI-ARIA tablist using O(1) delegation.
 * @param {KeyboardEvent} event Keydown event.
 * @param {HTMLElement} tablistEl Parent tablist element.
 * @returns {void}
 */
export function handleTablistKeydown(event, tablistEl) {
  const target = event.target?.closest?.('[role="tab"]');
  if (!target || !tablistEl) {
    return;
  }
  const tabs = [...tablistEl.querySelectorAll('[role="tab"]')];
  const nextIndex = getNextTabIndex(tabs.indexOf(target), tabs.length, event.key);
  if (nextIndex !== null) {
    event.preventDefault();
    activateAriaTab(tablistEl, tabs[nextIndex], true);
  }
}

/**
 * Stops any ongoing Web Speech synthesis readout and resets button label.
 * @param {HTMLButtonElement|null} buttonEl Read-aloud toggle button.
 * @returns {void}
 */
export function stopSpeechReadout(buttonEl) {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  activeSpeech = false;
  if (buttonEl) {
    buttonEl.textContent = UI_LABELS.readAloudDefault;
    buttonEl.setAttribute('aria-pressed', 'false');
  }
}

/**
 * Speaks the current advisory summary via Web Speech API with safe state toggling.
 * @param {string} text Plain text advisory summary to read aloud.
 * @param {string} languageCode Selected language key (`en`, `hi`, `mr`, `bn`, `ta`).
 * @param {HTMLButtonElement|null} buttonEl Read-aloud button element.
 * @param {HTMLElement|null} announcerEl Live region element.
 * @returns {boolean} True if speech started, false if stopped or unsupported.
 */
export function toggleAdvisorySpeech(text, languageCode, buttonEl, announcerEl) {
  const hasSpeech = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  if (!hasSpeech) {
    announcePolite(announcerEl, 'Web Speech synthesis is not supported in this browser.');
    return false;
  }
  if (activeSpeech) {
    stopSpeechReadout(buttonEl);
    announcePolite(announcerEl, 'Stopped advisory voice readout.');
    return false;
  }
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    announcePolite(announcerEl, 'No advisory content is loaded to read aloud.');
    return false;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.lang = (SUPPORTED_LANGUAGES[languageCode] || SUPPORTED_LANGUAGES.en).speechLang;
  utterance.rate = 0.98;
  utterance.onend = () => stopSpeechReadout(buttonEl);
  utterance.onerror = () => stopSpeechReadout(buttonEl);
  activeSpeech = true;
  if (buttonEl) {
    buttonEl.textContent = UI_LABELS.readAloudBusy;
    buttonEl.setAttribute('aria-pressed', 'true');
  }
  window.speechSynthesis.speak(utterance);
  return true;
}
