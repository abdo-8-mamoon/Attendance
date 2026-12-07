"""Category C — neighbourhood filtering.

10. average   11. gaussian   12. salt_pepper   13. median
"""
import cv2
import numpy as np


def average(image, kernel_size=3):
    """Box filter: every pixel becomes the mean of its k x k neighbourhood."""
    k = int(kernel_size)
    return cv2.filter2D(image, -1, np.ones((k, k), np.float32) / (k * k))


def gaussian(image, kernel_size=5, sigma=2.0):
    """Gaussian blur with an explicit sigma."""
    k = int(kernel_size)
    if k % 2 == 0:
        k += 1
    return cv2.GaussianBlur(image, (k, k), float(sigma))


def salt_pepper(image, density=0.05, seed=1337):
    """Replace a fraction of the pixels with pure black or pure white."""
    rng = np.random.default_rng(int(seed))
    result = image.copy()
    h, w = result.shape[:2]
    count = int(h * w * float(density))
    rows = rng.integers(0, h, count)
    cols = rng.integers(0, w, count)
    half = count // 2
    result[rows[:half], cols[:half]] = 255
    result[rows[half:], cols[half:]] = 0
    return result


def median(image, kernel_size=3):
    """Median filter: non-linear, removes impulse noise and keeps edges."""
    return cv2.medianBlur(image, int(kernel_size))
