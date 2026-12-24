# DSHM Open Source and Third-Party Notices

DSHM is an independent HarmonyOS client built on the MIT-licensed
DeepSeek Harness project. DSHM is not affiliated with, endorsed by, or
authorized by DeepSeek.

## Copyright notices

DSHM application, HarmonyOS adaptation, and modifications:

Copyright (c) 2026 sol

DeepSeek Harness upstream:

Copyright (c) 2026 DeepSeek

"DeepSeek", "DeepSeek Harness", and related names and marks belong to
their respective owners. The MIT licenses below grant copyright rights
only and do not grant trademark, service-mark, logo, endorsement, or
official-affiliation rights.

## MIT License

The following license applies to DSHM and to the DeepSeek Harness
components distributed under MIT, each with the copyright notices above.

MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Bundled third-party components

The packaged DSH core retains the upstream package-specific LICENSE,
COPYING, NOTICE, and THIRD_PARTY_NOTICES files for its dependency closure.
Those files control their respective components. Relevant components
include DeepSeek Harness and its client/server packages, Node.js and
native modules, Alpine Linux packages,
Git, Python, ripgrep, ffmpeg, and other libraries listed by the upstream
package manifests and retained notice files.

The ArkUI terminal also includes the xterm.js headless engine
(@xterm/headless 6.0.0, MIT). Its license ships in the entry module
under `licenses/xterm-headless.txt`.

The ArkUI background-job output uses the same Anser 2.3.5 ANSI parser as the
bundled WebUI. Its MIT license ships in the entry module as `licenses/anser.txt`.

The ArkUI plugin component filter includes @deepseek-ai/dsh-util-text-search
0.2.3-alpha.2 and fuzzysort 4.0.2, both under MIT. Their full notices ship in
the entry module under `licenses/dsh-util-text-search.txt` and
`licenses/fuzzysort.txt`.

The authoritative upstream project is:

https://github.com/deepseek-ai/deepseek-harness

