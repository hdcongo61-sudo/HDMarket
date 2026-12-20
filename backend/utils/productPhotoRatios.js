// Index by URL while editing so deletes, replacements and cover moves compose.
export function photoRatioIndex(images = [], ratios = []) {
  const byUrl = new Map(images.map((url, index) => [url, ratios?.[index]]));
  return {
    record({ secure_url, url, width, height }) {
      const source = secure_url || url;
      if (width > 0 && height > 0) byUrl.set(source, width / height);
    },
    ordered(sources) {
      return sources.map(source => byUrl.get(source) ?? null);
    }
  };
}
