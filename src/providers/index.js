'use strict';
const { createResponsesProvider } = require('./responses');

// Prefixos conhecidos: evita mandar a chave de um serviço para outro.
const PREFIXES = [['gsk_', ['groq', 'openskydive']], ['xai-', ['grok']], ['sk-ant-', ['claude', 'claudecode']], ['AIza', ['gemini']], ['sk-', ['openai']]];
const ownersOf = (key) => PREFIXES.find(([p]) => key.startsWith(p))?.[1] || null;

const providers = {
  groq: require('./groq'),
  openskydive: require('./openskydive'),
  claude: require('./claude'),
  claudecode: require('./claudecode'),
  gemini: require('./gemini'),
  grok: createResponsesProvider({
    base: 'https://api.grok.com/v1',
    preferred: ['grok-4.7', 'grok-4.6', 'grok-4.5'],
    modelFilter: (id) => /^grok-/.test(id) && !/imagine|voice|image|video|multi-agent/.test(id),
  }),
  openai: createResponsesProvider({
    base: 'https://api.openai.com/v1',
    preferred: ['gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-6-luna'],
    modelFilter: (id) => /^gpt-(5\.[5-9]|[6-9])/.test(id) && !/audio|realtime|image|transcribe|live|tts|codex|search/.test(id),
    extra: { reasoning: { effort: 'low' } },
  }),
};
module.exports = { providers, ownersOf };
