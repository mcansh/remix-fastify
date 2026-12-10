import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

import { getPackagesSync } from "@manypkg/get-packages"

const rootDir = fileURLToPath(new URL("..", import.meta.url))

// pre-release headings look like: "1.15.0-pre.2"
const PRE_RELEASE_HEADING_REGEXP = /^\d+\.\d+\.\d+-pre\.\d+$/i
// stable headings look like: "1.15.0"
const STABLE_HEADING_REGEXP = /^\d+\.\d+\.\d+$/i

const result = parseArgs({
  args: process.argv,
  options: {
    "dry-run": {
      type: "boolean",
      default: false,
    },
  },
})

main()

async function main() {
  if (isPrereleaseMode()) {
    console.log("🚫 Skipping changelog removal in prerelease mode")
    return
  }
  await removePreReleaseChangelogs()
  console.log("✅ Removed pre-release changelogs")
}

async function removePreReleaseChangelogs() {
  let allPackages = getPackagesSync(rootDir).packages

  let processes: Promise<any>[] = []
  for (let pkg of allPackages) {
    let changelogPath = path.join(pkg.dir, "CHANGELOG.md")
    if (!fs.existsSync(changelogPath)) {
      continue
    }
    // remove all lines between the pre-release heading and the next stable
    // heading
    let changelogFileContents = fs.readFileSync(changelogPath, "utf-8")
    processes.push(
      (async () => {
        // find the next pre-release heading
        let preReleaseHeadingIndex = findHeadingLineIndex(
          changelogFileContents,
          {
            level: 2,
            startAtIndex: 0,
            matcher: PRE_RELEASE_HEADING_REGEXP,
          },
        )

        while (preReleaseHeadingIndex !== -1) {
          let nextStableHeadingIndex = findHeadingLineIndex(
            changelogFileContents,
            {
              level: 2,
              startAtIndex: preReleaseHeadingIndex + 1,
              matcher: STABLE_HEADING_REGEXP,
            },
          )

          changelogFileContents = removeLines(changelogFileContents, {
            start: preReleaseHeadingIndex,
            end: nextStableHeadingIndex === -1 ? "max" : nextStableHeadingIndex,
          })

          preReleaseHeadingIndex = findHeadingLineIndex(changelogFileContents, {
            level: 2,
            startAtIndex: 0,
            matcher: PRE_RELEASE_HEADING_REGEXP,
          })
        }

        if (result.values["dry-run"]) {
          console.log("FILE CONTENTS:\n\n" + changelogFileContents)
        } else {
          await fs.promises.writeFile(
            changelogPath,
            changelogFileContents,
            "utf-8",
          )
        }
      })(),
    )
  }
  return Promise.all(processes)
}

function isPrereleaseMode() {
  let prereleaseFilePath = path.join(rootDir, ".changeset", "pre.json")
  return fs.existsSync(prereleaseFilePath)
}

function findHeadingLineIndex(
  markdownContents: string,
  {
    level,
    startAtIndex,
    matcher,
  }: { level: number; startAtIndex: any; matcher: RegExp },
): number {
  let index = markdownContents.split("\n").findIndex((line, i) => {
    if (i < startAtIndex || !line.startsWith(`${"#".repeat(level)} `))
      return false
    let headingContents = line.slice(level + 1).trim()
    return matcher.test(headingContents)
  })
  return index
}

function removeLines(
  markdownContents: string,
  { start, end }: { start: number; end: number | "max" },
): string {
  let lines = markdownContents.split("\n")
  lines.splice(start, end === "max" ? lines.length - start : end - start)
  return lines.join("\n")
}
