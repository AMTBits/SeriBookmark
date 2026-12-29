import { marked } from 'marked';

// BRANDING.md uses one second-level heading per language (Setext or ATX).
export function renderBranding(markdown) {
  const tokens = marked.lexer(markdown);
  const sections = new Map();
  let current;
  for (const token of tokens) {
    if (token.type === 'heading' && token.depth === 2) {
      if (sections.has(token.text)) throw new Error('Duplicate branding section: ' + token.text);
      current = [];
      sections.set(token.text, current);
    } else if (current) current.push(token);
  }
  return [['en', 'English'], ['es', 'Español']].map(([lang, title]) => {
    const body = marked.parser(sections.get(title) || []).trim();
    if (!body) throw new Error('Missing branding section: ' + title);
    return `<div class="about branding" lang="${lang}">${body}</div>`;
  }).join('');
}

// Only the approved project documents are compiled. Skip the editorial note and index.
export function renderHelp(markdown, lang) {
  const topics = markdown.split(/^## (?=\d+\. )/m).slice(1);
  if (!topics.length) throw new Error('Missing help topics: ' + lang);
  const sections = topics.map((topic, index) => {
    const [heading, ...questions] = topic.trim().split(/^### /m);
    const title = heading.trim().replace(/^\d+\. /, '');
    const rows = questions.map((question, i) => {
      const [, number, text, body] = /^(\d+\.\d+)\. (.+)\r?\n([\s\S]+)/.exec(question);
      if (number !== `${index + 1}.${i + 1}`) throw new Error('Unexpected question: ' + number);
      const answer = marked.parse(body)
        .replace(/<p><strong>(Importante?\.)<\/strong>/g, '<p class="help-warning"><strong>$1</strong>')
        .replace(/<p><strong>([^<]+)<\/strong><\/p>/g, '<p class="help-browser"><strong>$1</strong></p>');
      return `<details name="help-${lang}-${index}" data-question="${number}">
        <summary><span class="help-number">${number}</span><span>${text}</span></summary>
        <div class="help-answer">${answer}</div>
      </details>`;
    });
    return `<div class="help-topic"><h3>${title}</h3>${rows.join('')}</div>`;
  });
  return `<div lang="${lang}">${sections.join('')}</div>`;
}
