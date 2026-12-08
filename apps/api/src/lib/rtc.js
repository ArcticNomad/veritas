/** ICE servers for browsers: public STUN plus short-lived TURN credentials (coturn REST auth). */
import crypto from 'node:crypto';
import { config } from '../config.js';

export function iceServersFor(userId) {
  const servers = [];
  if (config.rtc.stunUrls.length) servers.push({ urls: config.rtc.stunUrls });
  if (config.rtc.turnUrls.length && config.rtc.turnSecret) {
    const username = `${Math.floor(Date.now() / 1000) + config.rtc.turnTtlSec}:${userId}`;
    const credential = crypto.createHmac('sha1', config.rtc.turnSecret).update(username).digest('base64');
    servers.push({ urls: config.rtc.turnUrls, username, credential });
  }
  return servers;
}
