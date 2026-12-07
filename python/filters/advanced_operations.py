"""Category E — advanced operations.

18. otsu_threshold   19. floyd_steinberg
"""
import cv2
import numpy as np


def otsu_threshold(image, invert=False):
    """Binarise with the threshold Otsu's method chooses automatically.

    Returns (threshold, binary_image).
    """
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
    flag = cv2.THRESH_BINARY_INV if invert else cv2.THRESH_BINARY
    threshold, binary = cv2.threshold(gray, 0, 255, flag + cv2.THRESH_OTSU)
    return threshold, binary


def floyd_steinberg(image, serpentine=False):
    """1-bit Floyd-Steinberg error-diffusion dithering on the grayscale image."""
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
    buf = gray.astype(np.float32)
    h, w = buf.shape
    for y in range(h):
        reverse = bool(serpentine) and (y % 2 == 1)
        xs = range(w - 1, -1, -1) if reverse else range(w)
        step = -1 if reverse else 1
        for x in xs:
            old = buf[y, x]
            new = 255.0 if old >= 128 else 0.0
            buf[y, x] = new
            err = old - new
            if 0 <= x + step < w:
                buf[y, x + step] += err * 7 / 16
            if y + 1 < h:
                if 0 <= x - step < w:
                    buf[y + 1, x - step] += err * 3 / 16
                buf[y + 1, x] += err * 5 / 16
                if 0 <= x + step < w:
                    buf[y + 1, x + step] += err * 1 / 16
    return np.clip(buf, 0, 255).astype(np.uint8)
