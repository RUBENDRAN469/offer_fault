/**
 * @fileoverview Unit tests for the 24/7 Help assistant's knowledge-base retrieval (frontend/js/chatbot.js).
 */
'use strict';

const { assert, describe, run } = require('../helpers');
const H = require('../../frontend/js/chatbot');

const intentOf = q => { const hit = H.retrieve(q); return hit ? hit.item.id : null; };

describe('Knowledge base', async () => {
  assert('knowledge base has 20+ intents, each with an answer', H.KB.length >= 20 && H.KB.every(i => i.id && i.a && i.k.length));
  assert('intent ids are unique', new Set(H.KB.map(i => i.id)).size === H.KB.length);
});

describe('Retrieval accuracy', async () => {
  const cases = [
    ['is my offer letter real?', 'verify'],
    ['they are asking me to pay a registration fee', 'fee'],
    ['what are risk flags', 'risk'],
    ['how do I delete my account', 'privacy'],
    ['our company was blacklisted wrongly', 'appeal'],
    ['what is an ORN', 'orn'],
    ['demo login details', 'demo'],
  ];
  cases.forEach(([q, want]) => assert(`"${q}" → ${want}`, intentOf(q) === want, String(intentOf(q))));
});

describe('Replies', async () => {
  const fallback = H.reply('qwerty zxcv');
  assert('unknown questions get a helpful fallback with links', /not sure/i.test(fallback.text) && fallback.links.length >= 1);
  assert('empty input does not throw', H.retrieve('') === null);
  const orn = H.reply('please check orn-2026-abcd-1234-wxyz');
  assert('a pasted ORN is detected (case-insensitive) and answered', /ORN-2026-ABCD-1234-WXYZ/.test(orn.text));
  assert('unregistered ORN warns never to pay a fee', /never pay/i.test(orn.text));
});

run('OfferVault — Help assistant');
