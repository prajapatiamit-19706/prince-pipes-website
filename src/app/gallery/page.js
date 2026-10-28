import { GalleryClient } from "@/components/gallery/GalleryClient";

export const metadata = {
  title: "Product Gallery | Prince Pipes & Fittings",
  description: "Explore our product gallery featuring precision-engineered industrial pipe fittings, threaded adaptors, barrel nipples, butterfly valves, lateral tees, and check valves.",
  keywords: [
    "pipe fittings gallery",
    "stainless steel fittings photos",
    "barrel nipple",
    "pipe adaptor",
    "butterfly valve",
    "lateral tee",
    "check valve",
    "industrial fittings India"
  ],
  openGraph: {
    title: "Product Gallery | Prince Pipes & Fittings",
    description: "Explore our product gallery featuring precision-engineered industrial pipe fittings, adaptors, valves, and couplings.",
    type: "website",
  },
};

export default function GalleryPage() {
  return <GalleryClient />;
}
