import type { Locator } from "@playwright/test";

/** Measure the least contrast with white anywhere behind the label, in its rendered text box. */
export async function minimumWhiteTextContrast(label: Locator) {
  const oldColour = await label.evaluate((element) => {
    const colour = element.style.color;
    element.style.color = "transparent";
    return colour;
  });

  try {
    const png = await label.screenshot();
    return await label.page().evaluate(async (imageBytes) => {
      const image = new Image();
      image.src = `data:image/png;base64,${imageBytes}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is unavailable for the contrast measurement.");
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const linear = (value: number) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      };
      let lightest = 0;
      for (let index = 0; index < data.length; index += 4) {
        const luminance = 0.2126 * linear(data[index]) + 0.7152 * linear(data[index + 1]) + 0.0722 * linear(data[index + 2]);
        lightest = Math.max(lightest, luminance);
      }
      return 1.05 / (lightest + 0.05);
    }, png.toString("base64"));
  } finally {
    await label.evaluate((element, colour) => { element.style.color = colour; }, oldColour);
  }
}
