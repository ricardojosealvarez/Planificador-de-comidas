import { describe, expect, it } from 'vitest';
import { APP_VERSION, APP_VERSION_LABEL } from './appVersion';

describe('app version', () => {
  it('usa version semver visible en cabecera', () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(APP_VERSION_LABEL).toBe(`Versión ${APP_VERSION}`);
  });
});
