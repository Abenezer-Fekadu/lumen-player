import { startEmbed } from '../dist/embed.js';

// Options come from the native host (window.LumenOptions) or, for iframes, as JSON after the #.
let options = window.LumenOptions ?? {};
try {
  if (location.hash.length > 1) options = JSON.parse(decodeURIComponent(location.hash.slice(1)));
} catch { /* not for us */ }
const allowedOrigins = document.querySelector('meta[name=lumen-origins]').content.split(/\s+/).filter(Boolean);
startEmbed(document.body, { ...options, allowedOrigins });
