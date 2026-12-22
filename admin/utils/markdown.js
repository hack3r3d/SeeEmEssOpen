import markdownIt from 'markdown-it';
import markdownItAttrs from 'markdown-it-attrs';

// Configure markdown-it with attrs support
export const md = markdownIt({
  html: true,
  breaks: true,
  linkify: true,
  typographer: true
}).use(markdownItAttrs);

export function parseFrontmatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return {};
  const fm = {};
  const lines = match[1].split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0 && !line.startsWith('  ') && !line.startsWith('\t')) {
      const key = line.slice(0, colonIdx).trim();
      let value = line.slice(colonIdx + 1).trim();

      // Check if this is a multi-line YAML array (gallery with objects)
      if (value === '' && i + 1 < lines.length && lines[i + 1].trim().startsWith('- ')) {
        const items = [];
        i++;
        let currentItem = null;
        while (i < lines.length && (lines[i].startsWith('  ') || lines[i].startsWith('\t') || lines[i].trim().startsWith('- '))) {
          const itemLine = lines[i].trim();
          if (itemLine.startsWith('- ')) {
            if (currentItem) items.push(currentItem);
            currentItem = {};
            const firstProp = itemLine.slice(2).trim();
            if (firstProp) {
              const propColon = firstProp.indexOf(':');
              if (propColon > 0) {
                const propKey = firstProp.slice(0, propColon).trim();
                let propVal = firstProp.slice(propColon + 1).trim();
                if (propVal.startsWith('"') && propVal.endsWith('"')) {
                  propVal = propVal.slice(1, -1).replace(/\\"/g, '"');
                }
                currentItem[propKey] = propVal;
              }
            }
          } else if (currentItem) {
            const propColon = itemLine.indexOf(':');
            if (propColon > 0) {
              const propKey = itemLine.slice(0, propColon).trim();
              let propVal = itemLine.slice(propColon + 1).trim();
              if (propVal.startsWith('"') && propVal.endsWith('"')) {
                propVal = propVal.slice(1, -1).replace(/\\"/g, '"');
              }
              currentItem[propKey] = propVal;
            }
          }
          i++;
        }
        if (currentItem) items.push(currentItem);
        fm[key] = items;
        continue;
      }

      // Handle quoted strings
      if (value.startsWith('"') && value.endsWith('"')) {
        value = value.slice(1, -1).replace(/\\"/g, '"');
      }
      // Handle inline arrays
      else if (value.startsWith('[')) {
        value = value.slice(1, -1).split(',').map(v => v.trim().replace(/^["']|["']$/g, ''));
      }
      // Handle booleans
      else if (value === 'true') {
        value = true;
      } else if (value === 'false') {
        value = false;
      }
      fm[key] = value;
    }
    i++;
  }
  return fm;
}

export function parseFrontmatterAndBody(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---\n*([\s\S]*)/);
  if (!match) return { frontmatter: {}, body: content };
  return { frontmatter: parseFrontmatter(content), body: match[2].trim() };
}

/**
 * Extract raw YAML blocks from frontmatter that the simple parser can't handle
 * (e.g. deeply nested structures like scorecard). Returns them as a raw string
 * that can be appended verbatim when rebuilding the file.
 */
export function extractUnmanagedFrontmatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return '';

  const managedKeys = ['title','synopsis','date','tags','image','imageCaption','imageCredit','imageFocalX','imageFocalY','author','gallery','images','showGallery','lede','status'];
  const rawYaml = match[1];
  const lines = rawYaml.split('\n');
  const unmanagedBlocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const colonIdx = line.indexOf(':');

    // Skip blank lines
    if (!line.trim()) { i++; continue; }

    // Only process top-level keys (no leading whitespace)
    if (colonIdx > 0 && !line.startsWith('  ') && !line.startsWith('\t')) {
      const key = line.slice(0, colonIdx).trim();

      if (managedKeys.includes(key)) {
        // Skip this key and any indented continuation lines
        i++;
        while (i < lines.length && (lines[i].startsWith('  ') || lines[i].startsWith('\t'))) {
          i++;
        }
        continue;
      }

      // Check if this unknown key has indented children (complex nested YAML)
      const blockStart = i;
      i++;
      while (i < lines.length && (lines[i].startsWith('  ') || lines[i].startsWith('\t'))) {
        i++;
      }
      // Only preserve as unmanaged if it has nested children
      // (simple key: value pairs are handled by buildMarkdown's unknown-key loop)
      if (i > blockStart + 1) {
        unmanagedBlocks.push(lines.slice(blockStart, i).join('\n'));
      }
    } else {
      i++;
    }
  }

  return unmanagedBlocks.join('\n');
}

export function buildMarkdown(fm, body, unmanagedYaml) {
  const tagArray = typeof fm.tags === 'string'
    ? fm.tags.split(',').map(t => t.trim()).filter(Boolean)
    : (fm.tags || []);

  const galleryArray = Array.isArray(fm.gallery) ? fm.gallery : [];
  const imagesArray = Array.isArray(fm.images) ? fm.images : [];

  const lines = [
    '---',
    'title: "' + (fm.title || '').replace(/"/g, '\\"') + '"',
    'synopsis: "' + (fm.synopsis || '').replace(/"/g, '\\"') + '"',
    'date: ' + fm.date,
    'tags: [' + tagArray.map(t => '"' + t + '"').join(', ') + ']',
  ];
  if (fm.image) lines.push('image: ' + fm.image);
  if (fm.imageCaption) lines.push('imageCaption: "' + fm.imageCaption.replace(/"/g, '\\"') + '"');
  if (fm.imageCredit) lines.push('imageCredit: "' + fm.imageCredit.replace(/"/g, '\\"') + '"');
  if (fm.imageFocalX !== undefined && fm.imageFocalX !== 50) lines.push('imageFocalX: ' + fm.imageFocalX);
  if (fm.imageFocalY !== undefined && fm.imageFocalY !== 50) lines.push('imageFocalY: ' + fm.imageFocalY);
  if (fm.author) lines.push('author: "' + fm.author.replace(/"/g, '\\"') + '"');
  if (imagesArray.length > 0) {
    const imagesYaml = imagesArray.map(item => {
      let yaml = '  - src: "' + (item.src || '') + '"';
      if (item.caption) yaml += '\n    caption: "' + item.caption.replace(/"/g, '\\"') + '"';
      if (item.credit) yaml += '\n    credit: "' + item.credit.replace(/"/g, '\\"') + '"';
      return yaml;
    }).join('\n');
    lines.push('images:\n' + imagesYaml);
  }
  if (galleryArray.length > 0) {
    const galleryYaml = galleryArray.map(item => {
      if (typeof item === 'string') {
        return '  - src: "' + item + '"';
      }
      let yaml = '  - src: "' + (item.src || '') + '"';
      if (item.caption) yaml += '\n    caption: "' + item.caption.replace(/"/g, '\\"') + '"';
      if (item.credit) yaml += '\n    credit: "' + item.credit.replace(/"/g, '\\"') + '"';
      if (item.focalX !== undefined && item.focalX !== 50) yaml += '\n    focalX: ' + item.focalX;
      if (item.focalY !== undefined && item.focalY !== 50) yaml += '\n    focalY: ' + item.focalY;
      return yaml;
    }).join('\n');
    lines.push('gallery:\n' + galleryYaml);
  }
  if (fm.showGallery) lines.push('showGallery: true');
  if (fm.lede === true) lines.push('lede: true');
  if (fm.status) lines.push('status: ' + fm.status);

  // Handle custom fields from customFields object.
  // Skip arrays/objects — those are nested structures (e.g. scorecards) that
  // round-trip through unmanagedYaml. Stringifying them here produces garbage
  // like "[object Object],[object Object],..." AND duplicates the unmanaged block.
  if (fm.customFields && typeof fm.customFields === 'object') {
    Object.entries(fm.customFields).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '' && typeof value !== 'object') {
        lines.push(key + ': "' + String(value).replace(/"/g, '\\"') + '"');
      }
    });
  }

  // Preserve any unknown top-level frontmatter keys (e.g. location, age, dream).
  // Same rule: skip arrays/objects — they belong to unmanagedYaml.
  const knownKeys = ['title','synopsis','date','tags','image','imageCaption','imageCredit','imageFocalX','imageFocalY','author','gallery','images','showGallery','lede','status','customFields'];
  Object.entries(fm).forEach(([key, value]) => {
    if (!knownKeys.includes(key) && value !== undefined && value !== null && value !== '' && typeof value !== 'object') {
      // Skip if already written via customFields
      const alreadyWritten = fm.customFields && typeof fm.customFields === 'object' && key in fm.customFields;
      if (!alreadyWritten) {
        lines.push(key + ': "' + String(value).replace(/"/g, '\\"') + '"');
      }
    }
  });

  // Append any unmanaged frontmatter blocks (e.g. scorecard) verbatim
  if (unmanagedYaml) {
    lines.push(unmanagedYaml);
  }

  lines.push('---');
  return lines.join('\n') + '\n\n' + body;
}
