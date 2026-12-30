import { Link } from "react-router"

export function meta() {
  return [{ title: "Prerender | React Router Fastify Example" }]
}

export default function Prerender() {
  return (
    <>
      <p className="mb-3.5 text-xs font-bold text-[#17776c] uppercase">
        Prerendered route
      </p>
      <h1 className="m-0 max-w-[12ch] text-[2.2rem] leading-[0.95] font-bold tracking-normal text-[#18202f] sm:text-5xl md:text-[4.2rem]">
        React Router builds this page ahead of time.
      </h1>
      <p className="mt-6 max-w-[58ch] text-lg leading-relaxed text-[#4f5a69]">
        In production, Fastify serves the HTML that React Router generated
        during the build. The page needs no data from a live request.
      </p>
      <div className="mt-8 flex flex-wrap gap-3 [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center [&>a]:rounded-md [&>a]:border [&>a]:border-[#18202f2e] [&>a]:px-4 [&>a]:font-bold [&>a]:text-inherit [&>a]:no-underline [&>a:first-child]:bg-[#18202f] [&>a:first-child]:text-white [&>a:not(:first-child)]:bg-white [&>a:not(:first-child)]:text-[#18202f]">
        <Link to="/">Home</Link>
        <Link to="/about">About</Link>
        <a href="/api/health">Fastify API</a>
      </div>
    </>
  )
}
