export class ApiError extends Error {
  constructor(status, code, message, report) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.report = report;
  }
}
