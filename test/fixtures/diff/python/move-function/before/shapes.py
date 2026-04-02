import math


def circle_area(radius):
    return math.pi * radius ** 2


def rectangle_area(width, height):
    return width * height


def circle_perimeter(radius):
    return 2 * math.pi * radius


def rectangle_perimeter(width, height):
    return 2 * (width + height)


def describe(shape, **size):
    if shape == "circle":
        area = circle_area(size["radius"])
        perimeter = circle_perimeter(size["radius"])
    elif shape == "rectangle":
        area = rectangle_area(size["width"], size["height"])
        perimeter = rectangle_perimeter(size["width"], size["height"])
    else:
        raise ValueError(f"unknown shape: {shape}")
    return f"{shape}: area={area:.2f}, perimeter={perimeter:.2f}"
