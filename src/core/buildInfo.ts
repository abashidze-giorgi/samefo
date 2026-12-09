declare const __APP_BUILD_ID__: string | undefined;
declare const __APP_BUILD_TIMESTAMP__: number | undefined;

export const APP_BUILD_ID: string =
  typeof __APP_BUILD_ID__ !== 'undefined' && __APP_BUILD_ID__
    ? __APP_BUILD_ID__
    : '2.1.0-dev';

export const APP_BUILD_TIMESTAMP: number =
  typeof __APP_BUILD_TIMESTAMP__ !== 'undefined' ? Number(__APP_BUILD_TIMESTAMP__) || 0 : 0;
