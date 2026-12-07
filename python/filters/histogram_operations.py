"""Category B — histogram operations.

6. histogram   7. blend   8. subtract   9. stretch
"""
import cv2
import numpy as np


def histogram(image, bins=256):
    """Return one histogram per BGR channel plus one for the grayscale image."""
    channels = [cv2.calcHist([image], [i], None, [bins], [0, 256]).ravel() for i in range(3)]
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    return {"blue": channels[0], "green": channels[1], "red": channels[2],
            "gray": cv2.calcHist([gray], [0], None, [bins], [0, 256]).ravel()}


def blend(image1, image2, alpha=0.5):
    """Weighted average of two images. The second one is resized to the first."""
    if image1.shape != image2.shape:
        image2 = cv2.resize(image2, (image1.shape[1], image1.shape[0]))
    return cv2.addWeighted(image1, float(alpha), image2, 1.0 - float(alpha), 0)


def subtract(image1, image2, mode="absolute"):
    """Pixel-wise difference. mode: "absolute" (|f-h|) or "clipped" (f-h)."""
    if image1.shape != image2.shape:
        image2 = cv2.resize(image2, (image1.shape[1], image1.shape[0]))
    a = image1.astype(np.int16)
    b = image2.astype(np.int16)
    if mode == "clipped":
        return np.clip(a - b, 0, 255).astype(np.uint8)
    return np.abs(a - b).astype(np.uint8)


def stretch(image, mode="minmax", clip_percent=2.0):
    """Linear contrast stretching of every channel to the full 0..255 range."""
    result = np.zeros_like(image)
    for c in range(3):
        channel = image[:, :, c]
        if mode == "percentile":
            lo = int(np.percentile(channel, float(clip_percent)))
            hi = int(np.percentile(channel, 100.0 - float(clip_percent)))
        else:
            lo, hi = int(channel.min()), int(channel.max())
        if hi <= lo:
            hi = min(255, lo + 1)
        stretched = (channel.astype(np.float32) - lo) * 255.0 / (hi - lo)
        result[:, :, c] = np.clip(stretched, 0, 255).astype(np.uint8)
    return result
