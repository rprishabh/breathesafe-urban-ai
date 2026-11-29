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
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      announcerEl.textContent = message;
    });
    return;
  }
  announcerEl.textContent = message;
}

/**
 * Updates panel visibility and selection attributes for a single tab node.
 * @param {Element} tab Tab element.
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
 * @param {Element} tablistEl Parent `[role="tablist"]` container.
 * @param {Element} targetTab Tab button to activate.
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
    /** @type {HTMLElement} */ (targetTab).focus();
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
  const eventTarget = /** @type {Element|null} */ (event.target || null);
  const target = eventTarget?.closest?.('[role="tab"]');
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
 * Computes the next option index for combobox ArrowDown/ArrowUp navigation.
 * @param {number} currentIndex Active option index (`-1` when none selected).
 * @param {number} totalOptions Total listbox option count.
 * @param {string} key KeyboardEvent.key value.
 * @returns {number|null} Next option index or null for unhandled keys.
 */
export function getNextOptionIndex(currentIndex, totalOptions, key) {
  if (totalOptions <= 0) {
    return null;
  }
  if (key === 'ArrowDown') {
    return currentIndex < totalOptions - 1 ? currentIndex + 1 : 0;
  }
  if (key === 'ArrowUp') {
    return currentIndex > 0 ? currentIndex - 1 : totalOptions - 1;
  }
  return null;
}

/**
 * Synchronizes active descendant and `aria-selected` highlight across listbox options.
 * @param {HTMLInputElement|null} inputEl Combobox input element.
 * @param {HTMLElement|null} listboxEl Listbox container element.
 * @param {number} nextIndex Target option index (`-1` clears highlight).
 * @returns {void}
 */
export function updateComboboxActiveOption(inputEl, listboxEl, nextIndex) {
  const options = listboxEl ? [...listboxEl.querySelectorAll('[role="option"]')] : [];
  for (let i = 0; i < options.length; i += 1) {
    const active = i === nextIndex;
    options[i].classList.toggle('is-active', active);
    options[i].setAttribute('aria-selected', active ? 'true' : 'false');
  }
  const activeOption = nextIndex >= 0 ? options[nextIndex] : null;
  if (activeOption) {
    activeOption.scrollIntoView?.({ block: 'nearest' });
    inputEl?.setAttribute('aria-activedescendant', activeOption.id);
    return;
  }
  inputEl?.removeAttribute('aria-activedescendant');
}

/**
 * Collapses the city combobox popup cleanly and clears active option state.
 * @param {HTMLInputElement|null} inputEl Combobox input element.
 * @param {HTMLElement|null} listboxEl Listbox popup container.
 * @returns {void}
 */
export function closeCitySuggestions(inputEl, listboxEl) {
  if (listboxEl) {
    listboxEl.hidden = true;
    listboxEl.replaceChildren();
  }
  inputEl?.setAttribute('aria-expanded', 'false');
  inputEl?.removeAttribute('aria-activedescendant');
}

/**
 * Handles ArrowDown, ArrowUp, Enter, and Escape keyboard navigation on the city combobox.
 * @param {KeyboardEvent} event Keydown event on input element.
 * @param {HTMLInputElement|null} inputEl Combobox input element.
 * @param {HTMLElement|null} listboxEl Listbox popup element.
 * @param {Function} onPick Callback receiving chosen suggestion index.
 * @param {Function} [onCancel] Optional callback cancelling pending async searches.
 * @returns {void}
 */
export function handleComboboxKeydown(event, inputEl, listboxEl, onPick, onCancel = undefined) {
  if (!listboxEl || listboxEl.hidden) {
    return;
  }
  const options = [...listboxEl.querySelectorAll('[role="option"]')];
  const activeId = inputEl?.getAttribute('aria-activedescendant') || '';
  const currentIndex = options.findIndex((opt) => opt.id === activeId);
  if (event.key === 'Escape') {
    event.preventDefault();
    onCancel?.();
    closeCitySuggestions(inputEl, listboxEl);
    return;
  }
  if (event.key === 'Enter' && currentIndex >= 0) {
    event.preventDefault();
    const picked = /** @type {HTMLElement} */ (options[currentIndex]);
    onPick(Number(picked.dataset?.suggestionIndex));
    return;
  }
  const nextIndex = getNextOptionIndex(currentIndex, options.length, event.key);
  if (nextIndex !== null) {
    event.preventDefault();
    updateComboboxActiveOption(inputEl, listboxEl, nextIndex);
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
  const hasSpeech =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';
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
