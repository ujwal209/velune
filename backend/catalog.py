# Prices use whole Indian rupees in the catalog.
def product(slug, name, category, price, image, alt, color, description, *, options=None,
            previous_price=None, badge=None, stock=12, color_hex=None):
    return {
        "slug": slug, "name": name, "category": category, "price": price,
        "image": f"/images/{image}.jpg", "alt": alt, "color": color, "color_hex": color_hex,
        "description": description, "options": options or ["One size"],
        "previous_price": previous_price, "badge": badge, "initial_stock": stock,
    }


PRODUCTS = {
    item["slug"]: item for item in [
        product(
            "weekend-trench", "The Weekend Trench", "Clothing", 4290, "trench",
            "Model in a beige trench coat holding a small bag", "Oat",
            "A softly structured trench with a belted waist, roomy sleeves and a length that layers easily.",
            options=["XS", "S", "M", "L", "XL"], badge="New", color_hex="#C8B69D",
        ),
        product(
            "studio-bag", "The Studio Bag", "Accessories", 2490, "bag",
            "Hands holding a structured brown handbag", "Espresso",
            "A structured top-handle bag with a compact shape for the things you take everywhere.",
            badge="Bestseller", color_hex="#4B332F",
        ),
        product(
            "everyday-hoops", "Everyday Gold Hoops", "Jewellery", 1190, "hoops",
            "Gold hoop earrings on satin", "Gold",
            "Rounded gold-tone hoops with a clean profile and an easy close.", color_hex="#C8A04F",
        ),
        product(
            "petal-face-oil", "Petal Face Oil", "Beauty", 990, "serum",
            "Amber glass dropper bottle on a warm pastel background", "30 ml",
            "A lightweight facial oil concept for the last step of your evening routine.",
            options=["30 ml"], previous_price=1290, badge="Sale",
        ),
        product(
            "sunday-shirt", "The Sunday Shirt", "Clothing", 1890, "shirt",
            "Model wearing a relaxed white button-down shirt", "Chalk",
            "An easy white button-down with a relaxed fit, a crisp collar and rolled-up potential.", color_hex="#F5F2E9",
            options=["XS", "S", "M", "L", "XL"],
        ),
        product(
            "after-hours-dress", "After Hours Dress", "Clothing", 2990, "dress",
            "Model posing in a black dress against a simple background", "Black",
            "A simple black dress styled for evenings out, with an understated silhouette.",
            options=["XS", "S", "M", "L", "XL"], previous_price=3590, color_hex="#232127",
        ),
        product(
            "aureole-necklace", "Aureole Necklace", "Jewellery", 1490, "pendant",
            "Fine gold-tone necklace photographed in close-up", "Gold",
            "A fine gold-tone necklace with a small pendant for wearing alone or layering.",
            badge="New", color_hex="#C8A04F",
        ),
        product(
            "arc-shoulder-bag", "The Arc Shoulder Bag", "Accessories", 2290, "black-bag",
            "Black bag photographed against a white backdrop", "Onyx",
            "A black shoulder bag in a pared-back shape that works with day and evening outfits.", color_hex="#29262B",
        ),
    ]
}
