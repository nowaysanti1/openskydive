'use strict';
// O nome vem só do que o utilizador diz ou escreve na app.
function cleanName(raw, exact = false) {
  const s = String(raw || '').replace(/[^\p{L}\p{M}' -]/gu, ' ').replace(/\s+/g, ' ').replace(/^[' -]+|[' -]+$/g, '').slice(0, 40).trim();
  if (!/\p{L}/u.test(s) || s.split(' ').length > 5) return null;
  return !exact && s === s.toLowerCase() ? s.replace(/(^|[ -])(?!(?:da|de|do|das|dos|e)(?: |$))\p{L}/gu, (c) => c.toUpperCase()) : s;
}
const partOfDay = (hour) => (hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 20 ? 'afternoon' : 'evening');
const GREETING = {
  pt: { morning: 'Bom dia', afternoon: 'Boa tarde', evening: 'Boa noite' },
  en: { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening' },
};
const greeting = (name, lang, hour = new Date().getHours()) => {
  // Em inglês a noite começa mais cedo.
  const part = lang === 'en' && hour >= 18 ? 'evening' : partOfDay(hour);
  return `${GREETING[lang === 'en' ? 'en' : 'pt'][part]}, ${name}`;
};
const aboutName = (name) => (name
  ? `\n\nThe user's name is ${name}. Use it in greetings and otherwise only now and then, never in every reply. If older messages or saved facts use another name for them, that name is out of date: never use it.`
  : "\n\nYou do not know the user's name. If they tell you, save it with set_user_name.");
// Só na primeira mensagem de cada conversa.
const greetNow = (name, lang) => `\n\nThis is the first message of a new conversation: begin your spoken reply with a short greeting such as "${greeting(name, lang)}." and then answer.`;
// Só para a voz: troca o nome escrito pela forma como se diz.
const sayName = (text, name, say) => (name && say ? text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'), () => say) : text);
module.exports = { sayName, cleanName, greeting, aboutName, greetNow };
