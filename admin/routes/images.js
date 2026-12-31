import { Router } from 'express';
import fs from 'fs';
import { join, parse as parsePath } from 'path';
import sharp from 'sharp';
import { getPublicDir, getImageSizes } from '../config.js';
import { runGit } from '../utils/git.js';

const router = Router();

// Track deleted images for git staging
export let deletedImages = [];

export function clearDeletedImages() {
  deletedImages = [];
}

const SIZES = [
  { width: 800, suffix: '-800' },
  { width: 600, suffix: '-600' },
  { width: 400, suffix: '-400' },
  { width: 150, suffix: '-thumb' }
];
const MAX_WIDTH = 2000;
const WEBP_QUALITY = 82;

// Every filename belonging to an image, given its original or any of its sizes
export function imageFamily(filename) {
  const { dir, name, ext } = parsePath(filename);
  let base = name.replace(/-(800|600|400|thumb)$/, '');
  // "route-400.jpg" with no "route.jpg" beside it is an original, not a size
  if (!fs.existsSync(join(getPublicDir(), dir, base + ext))) base = name;
  return ['', ...SIZES.map(s => s.suffix)].map(suffix => join(dir, base + suffix + ext));
}

// List images
router.get('/', (req, res) => {
  const images = fs.readdirSync(getPublicDir()).filter(f => /\.(jpg|jpeg|png|gif|webp|svg)$/i.test(f));
  res.json(images);
});

// Upload image (converts to WebP and creates multiple sizes)
router.post('/', async (req, res) => {
  const { filename, data } = req.body;
  if (!filename || !data) return res.status(400).json({ error: 'Missing filename or data' });

  try {
    const base64Data = data.replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');

    const parsed = parsePath(filename);
    const safeName = parsed.name.replace(/[^a-zA-Z0-9_-]/g, '-');
    const ext = parsed.ext.toLowerCase() || '.jpg';

    const metadata = await sharp(buffer).metadata();
    // GIFs, SVGs and anything animated keep their format, the rest become WebP
    const convert = !['.gif', '.svg'].includes(ext) && !(metadata.pages > 1);
    const outExt = convert ? '.webp' : ext;

    const write = async (suffix, width) => {
      const name = safeName + suffix + outExt;
      let image = sharp(buffer);
      if (convert) image = image.rotate(); // apply the camera's orientation
      image = image.resize({ width, withoutEnlargement: true });
      if (convert) image = image.webp({ quality: WEBP_QUALITY });
      await image.toFile(join(getPublicDir(), name));
      return name;
    };

    const originalName = safeName + outExt;
    if (convert) await write('', MAX_WIDTH);
    else fs.writeFileSync(join(getPublicDir(), originalName), buffer);

    // Templates ask for every size, so small WebP images get them all too
    const generatedFiles = [originalName];
    for (const size of SIZES) {
      if (convert || metadata.width > size.width) {
        generatedFiles.push(await write(size.suffix, size.width));
      }
    }

    console.log('Generated images:', generatedFiles);
    res.json({
      success: true,
      filename: originalName,
      // What a post should point at: the 800px version when there is one
      display: convert ? safeName + '-800.webp' : originalName,
      sizes: generatedFiles,
      original: { width: metadata.width, height: metadata.height }
    });
  } catch (err) {
    console.error('Image processing error:', err);
    res.status(500).json({ error: 'Image processing failed: ' + err.message });
  }
});

// Delete an image and all its sizes
router.delete('/:filename', (req, res) => {
  const filename = req.params.filename;
  if (!filename) return res.status(400).json({ error: 'Missing filename' });

  try {
    const deleted = [];
    const gitTracked = [];

    imageFamily(filename).forEach(imgName => {
      const imgPath = join(getPublicDir(), imgName);
      const gitPath = 'public/' + imgName;

      if (fs.existsSync(imgPath)) {
        fs.unlinkSync(imgPath);
        deleted.push(imgName);

        try {
          runGit('git ls-files --error-unmatch "' + gitPath + '"');
          runGit('git rm --cached "' + gitPath + '"');
          gitTracked.push(imgName);
          deletedImages.push(gitPath);
        } catch (e) {
          // File not tracked in git
        }
      }
    });

    console.log('Deleted images:', deleted);
    if (gitTracked.length > 0) {
      console.log('Staged for git deletion:', gitTracked);
    }

    res.json({ success: true, deleted, gitTracked });
  } catch (err) {
    console.error('Delete image error:', err);
    res.status(500).json({ error: err.message });
  }
});

export default router;
