"""Category D — morphological operations on the grayscale intensity.

14. dilation   15. erosion   16. opening   17. closing
"""
import cv2


def structuring_element(size=3, shape="square"):
    """Square or cross structuring element of the requested size."""
    kind = cv2.MORPH_CROSS if shape == "cross" else cv2.MORPH_RECT
    return cv2.getStructuringElement(kind, (int(size), int(size)))


def _gray(image):
    return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image


def dilation(image, size=3, shape="square"):
    """Local maximum: bright regions grow."""
    return cv2.dilate(_gray(image), structuring_element(size, shape), iterations=1)


def erosion(image, size=3, shape="square"):
    """Local minimum: bright regions shrink."""
    return cv2.erode(_gray(image), structuring_element(size, shape), iterations=1)


def opening(image, size=3, shape="square"):
    """Erosion followed by dilation: removes small bright details."""
    return cv2.morphologyEx(_gray(image), cv2.MORPH_OPEN, structuring_element(size, shape))


def closing(image, size=3, shape="square"):
    """Dilation followed by erosion: fills small dark holes."""
    return cv2.morphologyEx(_gray(image), cv2.MORPH_CLOSE, structuring_element(size, shape))
