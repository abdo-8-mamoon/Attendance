"""Category A — point (pixel-by-pixel) operations.

1. to_grayscale   2. brightness   3. scale   4. complement   5. solarize
"""
import cv2
import numpy as np


def to_grayscale(image, method="luminance"):
    """Convert a BGR image to a single-channel grayscale image.

    method: "luminance" (BT.601), "average" or "lightness".
    """
    b, g, r = cv2.split(image.astype(np.float32))
    if method == "average":
        gray = (r + g + b) / 3.0
    elif method == "lightness":
        gray = (np.maximum(np.maximum(r, g), b) + np.minimum(np.minimum(r, g), b)) / 2.0
    else:
        gray = 0.299 * r + 0.587 * g + 0.114 * b
    return np.clip(gray, 0, 255).astype(np.uint8)


def brightness(image, offset):
    """Add a constant to every channel (positive brightens, negative darkens)."""
    return np.clip(image.astype(np.int16) + int(offset), 0, 255).astype(np.uint8)


def scale(image, factor, mode="multiply"):
    """Multiply or divide the intensity by a factor. Division by zero is guarded."""
    factor = float(factor)
    if factor == 0:
        factor = 0.05
    data = image.astype(np.float32)
    result = data / factor if mode == "divide" else data * factor
    return np.clip(result, 0, 255).astype(np.uint8)


def complement(image):
    """Photographic negative: g = 255 - f."""
    return 255 - image


def solarize(image, threshold=128):
    """Invert only the channels brighter than the threshold."""
    result = image.copy()
    mask = image > int(threshold)
    result[mask] = 255 - image[mask]
    return result
