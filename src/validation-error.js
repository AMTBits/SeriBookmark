// Distinguish invalid data from technical failures without parsing translated messages.
export class ValidationError extends Error {
  constructor(message, { fields = [], serviceIndex } = {}) {
    super(message);
    this.fields = fields;
    this.serviceIndex = serviceIndex;
  }
}
