const staticExport = process.env.NEXT_PUBLIC_STATIC_EXPORT === '1'

/** @type {import('next').NextConfig} */
const nextConfig = {
  pageExtensions: staticExport ? ['tsx', 'ts', 'jsx', 'js'] : ['local.tsx', 'local.ts', 'tsx', 'ts', 'jsx', 'js'],
  ...(staticExport && { output: 'export', distDir: 'dist/site' }),
  images: {
    unoptimized: true,
  },
}

export default nextConfig
