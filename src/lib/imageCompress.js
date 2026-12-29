export async function compressImageToJpeg(file, { maxSide = 1600, quality = 0.82 } = {}) {
  if (!file) {
    throw new Error('Berkas gambar tidak ditemukan.');
  }

  let source;
  let width;
  let height;
  let revokeInputUrl = null;

  if (typeof createImageBitmap === 'function') {
    try {
      source = await createImageBitmap(file);
      width = source.width;
      height = source.height;
    } catch {
      source = null;
    }
  }

  if (!source) {
    const objectUrl = URL.createObjectURL(file);
    revokeInputUrl = objectUrl;
    source = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Gagal membaca berkas foto.'));
      img.src = objectUrl;
    });
    width = source.naturalWidth || source.width;
    height = source.naturalHeight || source.height;
  }

  try {
    const longest = Math.max(width, height, 1);
    const scale = longest > maxSide ? maxSide / longest : 1;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung kompresi gambar Canvas.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(source, 0, 0, targetW, targetH);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) {
            resolve(result);
          } else {
            reject(new Error('Gagal mengompres foto ke format JPEG.'));
          }
        },
        'image/jpeg',
        quality
      );
    });

    const previewUrl = URL.createObjectURL(blob);
    return {
      blob,
      width: targetW,
      height: targetH,
      sizeBytes: blob.size,
      previewUrl,
    };
  } finally {
    if (source && typeof source.close === 'function') {
      source.close();
    }
    if (revokeInputUrl) {
      URL.revokeObjectURL(revokeInputUrl);
    }
  }
}

export function formatFileSize(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  const kb = num / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}
