import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { redact, StructuredLogger } from './structured-logger';

describe('StructuredLogger', () => {
    it('redacts common credential formats', () => {
        const result = redact('password=secret123 Bearer abc123 postgresql://user:pass@host/db');
        expect(result).not.toContain('secret123');
        expect(result).not.toContain('abc123');
        expect(result).not.toContain('user:pass');
    });

    it('writes errors separately and omits arbitrary objects and stacks', () => {
        const directory = mkdtempSync(join(tmpdir(), 'daybook-log-test-'));
        const previous = process.env.LOG_DIRECTORY;
        const previousFiles = process.env.LOG_FILES_ENABLED;
        process.env.LOG_DIRECTORY = directory;
        process.env.LOG_FILES_ENABLED = 'true';
        const output = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
        const errors = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
        try {
            const logger = new StructuredLogger();
            logger.log({ password: 'private' });
            logger.error(new Error('private journal'), 'private stack', 'TestContext');
            const day = new Date().toISOString().slice(0, 10);
            const app = readFileSync(join(directory, 'application-' + day + '.log'), 'utf8');
            const error = readFileSync(join(directory, 'error-' + day + '.log'), 'utf8');
            expect(app).not.toContain('private');
            expect(error).not.toContain('private');
            expect(JSON.parse(error).level).toBe('error');
            expect(error.trim().split(String.fromCharCode(10))).toHaveLength(1);
        } finally {
            output.mockRestore();
            errors.mockRestore();
            if (previous === undefined) delete process.env.LOG_DIRECTORY;
            else process.env.LOG_DIRECTORY = previous;
            if (previousFiles === undefined) delete process.env.LOG_FILES_ENABLED;
            else process.env.LOG_FILES_ENABLED = previousFiles;
            rmSync(directory, { recursive: true, force: true });
        }
    });
});
