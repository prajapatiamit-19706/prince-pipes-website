// Data extracted from public/images/Gallery directory

export const galleryCategories = [
  "All",
  "Fittings",
  "Valves",
  "Couplings & Adaptors"
];

// Helper to create gallery items with rich SEO metadata
const createItem = (id, src, category, title, alt) => ({
  id,
  src,
  category,
  title,
  alt
});

export const galleryItems = [
  createItem(
    "ss-adaptor",
    "/images/Gallery/Adaptor.webp",
    "Couplings & Adaptors",
    "Stainless Steel Pipe Adaptor",
    "Precision-engineered stainless steel pipe adaptor fitting for high-pressure industrial piping - Prince Pipes & Fittings"
  ),
  createItem(
    "barrel-nipple",
    "/images/Gallery/Barrel%20nipple.webp",
    "Fittings",
    "Threaded Barrel Nipple",
    "Heavy-duty industrial stainless steel threaded barrel nipple pipe fitting - Prince Pipes & Fittings"
  ),
  createItem(
    "butterfly-valve",
    "/images/Gallery/Butterfly%20valve.webp",
    "Valves",
    "Industrial Butterfly Valve",
    "High-performance wafer type industrial butterfly valve for fluid regulation - Prince Pipes & Fittings"
  ),
  createItem(
    "lateral-tee",
    "/images/Gallery/Lateral%20tee.webp",
    "Fittings",
    "45-Degree Lateral Tee",
    "Heavy-duty forged and buttweld 45-degree lateral tee pipe fitting - Prince Pipes & Fittings"
  ),
  createItem(
    "non-return-valve",
    "/images/Gallery/Non%20return%20Valve.webp",
    "Valves",
    "Non-Return Valve (NRV)",
    "Stainless steel non-return check valve (NRV) for unidirectional flow prevention - Prince Pipes & Fittings"
  ),
  createItem(
    "non-return-valve-inline",
    "/images/Gallery/Non%20return%20Valve1.webp",
    "Valves",
    "Inline Flow Check Valve",
    "Precision inline non-return check valve for high-temperature and chemical pipelines - Prince Pipes & Fittings"
  ),
  createItem(
    "pipe-plug",
    "/images/Gallery/Plug.webp",
    "Fittings",
    "Hex Head Threaded Pipe Plug",
    "Forged high-pressure hex head threaded pipe plug fitting - Prince Pipes & Fittings"
  ),
  createItem(
    "pipe-coupling",
    "/images/Gallery/coupling.webp",
    "Couplings & Adaptors",
    "Precision Pipe Coupling",
    "Industrial grade socket weld and threaded stainless steel pipe coupling - Prince Pipes & Fittings"
  )
];
