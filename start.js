// Lets the phone keep a copy of the app for use without internet.
'use strict';
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
