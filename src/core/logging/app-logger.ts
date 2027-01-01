import { structuredLogger } from './structured-logger';

// Application code depends on this facade. The sink can be changed in one place.
export class AppLogger {
    constructor(private readonly context: string) {}
    log(message: unknown, ..._params: unknown[]) { structuredLogger.log(message, this.context); }
    warn(message: unknown, ..._params: unknown[]) { structuredLogger.warn(message, this.context); }
    error(message: unknown, ..._params: unknown[]) { structuredLogger.error(message, this.context); }
    debug(message: unknown, ..._params: unknown[]) { structuredLogger.debug(message, this.context); }
    verbose(message: unknown, ..._params: unknown[]) { structuredLogger.verbose(message, this.context); }
    fatal(message: unknown, ..._params: unknown[]) { structuredLogger.fatal(message, this.context); }
}
