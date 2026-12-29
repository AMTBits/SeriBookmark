import { t } from './i18n/index.js';
import { ValidationError } from './validation-error.js';

function rangeMessage(field) {
  return field === 'episode' ? t('episodeRange') : t('seasonInputRange');
}

// Enforce the limit in the editor only. Older backups can contain larger
// numbers that must survive edits to unrelated fields.
export function readProgress(value, field, original, serviceIndex) {
  if (value === '' && serviceIndex === undefined) return null;
  const maxDigits = field === 'episode' ? 5 : 3;
  if (!/^[0-9]+$/.test(value) || (value.length > maxDigits && value !== String(original)) ||
      (field === 'episode' && Number(value) === 0)) {
    const prefix = serviceIndex === undefined ? '' : t('serviceNumber', serviceIndex + 1) + ' ';
    throw new ValidationError(prefix + rangeMessage(field), { fields: [field], serviceIndex });
  }
  return Number(value);
}

export function setupProgressInputs(form) {
  function checkInsertion(event) {
    const input = event.target;
    if (!input.matches('input[inputmode="numeric"]')) return;
    const pasted = event.type === 'paste';
    const text = pasted ? event.clipboardData?.getData('text/plain') : event.data;
    if (!text) return;
    const remaining = input.value.length - (input.selectionEnd - input.selectionStart);
    if (/^[0-9]+$/.test(text) && remaining + text.length <= input.maxLength) return;
    // Reject the whole paste before maxlength truncates it to a different number.
    event.preventDefault();
    if (pasted) {
      input.setCustomValidity(rangeMessage(input.name));
      input.reportValidity();
      input.setCustomValidity('');
    }
  }
  form.addEventListener('beforeinput', checkInsertion);
  form.addEventListener('paste', checkInsertion);
}
