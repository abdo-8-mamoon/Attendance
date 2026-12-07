"""Run all 19 PIXEL LAB operations from the command line.

    python main_demo.py photo.jpg          # writes every result into ./output
    python main_demo.py --self-test        # synthesises a test image and runs everything
"""
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from filters import advanced_operations as adv          # noqa: E402
from filters import histogram_operations as hist       # noqa: E402
from filters import morphological_operations as morph  # noqa: E402
from filters import point_operations as point          # noqa: E402
from filters import spatial_filters as spatial         # noqa: E402


def synthetic_image():
    """A colourful test image so the demo also works without a photo."""
    img = np.zeros((360, 480, 3), np.uint8)
    for x in range(480):
        img[:, x] = (int(255 * x / 479), int(120 + 80 * np.sin(x / 40)), 200 - int(180 * x / 479))
    cv2.rectangle(img, (60, 60), (200, 200), (255, 255, 255), -1)
    cv2.circle(img, (340, 150), 70, (40, 220, 255), -1)
    cv2.putText(img, "PIXEL LAB", (70, 320), cv2.FONT_HERSHEY_SIMPLEX, 1.3, (255, 255, 255), 3)
    return img


def main():
    if len(sys.argv) > 1 and sys.argv[1] != "--self-test":
        image = cv2.imread(sys.argv[1])
        if image is None:
            print("Could not read", sys.argv[1])
            return 1
    else:
        image = synthetic_image()

    out = "output"
    os.makedirs(out, exist_ok=True)
    second = cv2.flip(image, 1)

    results = {
        "01_grayscale.png": point.to_grayscale(image),
        "02_brightness.png": point.brightness(image, 40),
        "03_multiply.png": point.scale(image, 1.5),
        "04_complement.png": point.complement(image),
        "05_solarize.png": point.solarize(image, 128),
        "07_blend.png": hist.blend(image, second, 0.5),
        "08_subtract.png": hist.subtract(image, second),
        "09_stretch.png": hist.stretch(image),
        "10_average.png": spatial.average(image, 5),
        "11_gaussian.png": spatial.gaussian(image, 5, 2.0),
        "13_median.png": spatial.median(spatial.salt_pepper(image, 0.05), 3),
        "14_dilation.png": morph.dilation(image, 3),
        "15_erosion.png": morph.erosion(image, 3),
        "16_opening.png": morph.opening(image, 3),
        "17_closing.png": morph.closing(image, 3),
        "19_dither.png": adv.floyd_steinberg(image),
    }

    threshold, binary = adv.otsu_threshold(image)
    results["18_otsu.png"] = binary
    print("Otsu threshold:", threshold)

    hists = hist.histogram(image)
    print("Histogram peaks (B, G, R):",
          int(np.argmax(hists["blue"])), int(np.argmax(hists["green"])), int(np.argmax(hists["red"])))

    results["12_salt_pepper.png"] = spatial.salt_pepper(image, 0.05)

    for name, result in results.items():
        cv2.imwrite(os.path.join(out, name), result)
    print("Wrote", len(results), "images into ./" + out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
