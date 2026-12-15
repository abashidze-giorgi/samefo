declare const __APP_BASE_VERSION__: string | undefined;
declare const __APP_BUILD_ID__: string | undefined;
declare const __APP_BUILD_TIMESTAMP__: number | undefined;

export const APP_BASE_VERSION: string =
  typeof __APP_BASE_VERSION__ !== 'undefined' && __APP_BASE_VERSION__
    ? __APP_BASE_VERSION__
    : '2.3.0';

export const APP_BUILD_ID: string =
  typeof __APP_BUILD_ID__ !== 'undefined' && __APP_BUILD_ID__
    ? __APP_BUILD_ID__
    : '2.3.0-dev';

export const APP_BUILD_TIMESTAMP: number =
  typeof __APP_BUILD_TIMESTAMP__ !== 'undefined' ? Number(__APP_BUILD_TIMESTAMP__) || 0 : 0;
