// Errors the services raise. Each carries the HTTP status a route should answer with,
// so route handlers translate without knowing any rule. The MCP server shows the message.

export class ServiceError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
  }
}

export class ValidationError extends ServiceError {
  constructor(message) { super(message, 422); }
}

export class ForbiddenError extends ServiceError {
  constructor(message) { super(message, 403); }
}

export class NotFoundError extends ServiceError {
  constructor(message) { super(message, 404); }
}

export class ConflictError extends ServiceError {
  constructor(message) { super(message, 409); }
}

// The session-scheduling rule has its own error, so tests and routes can tell it apart.
export class SessionClashError extends ConflictError {}

export class GroupFullError extends ConflictError {}
