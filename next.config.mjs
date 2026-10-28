/** @type {import('next').NextConfig} */
const nextConfig = {
  /* config options here */
  reactCompiler: true,
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
    ],
  },
  async rewrites() {
    return [
      {
        source: '/pdfs/:path*',
        destination: '/catalogue_pdf/:path*',
      },
      {
        source: '/catalogue.pdf',
        destination: '/catalogue_pdf/PPF%20CATALOGUE.pdf',
      },
      {
        source: '/catalogue-pdf',
        destination: '/catalogue_pdf/PPF%20CATALOGUE.pdf',
      },
    ];
  },
};

export default nextConfig;
