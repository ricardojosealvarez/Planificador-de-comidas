import packageJson from '../package.json';

const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;

export const APP_VERSION = packageJson.version;

if (!SEMVER_PATTERN.test(APP_VERSION)) {
  throw new Error(`Versión inválida: ${APP_VERSION}`);
}

export const APP_VERSION_LABEL = `Versión ${APP_VERSION}`;
