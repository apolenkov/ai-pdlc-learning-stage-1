// Link checks: relative links and anchors offline, external links and anchors over the network.

import { posix } from 'node:path';
import { anchors, links, metaRefresh } from './markdown.ts';
import { SELF_REPO, type Problem } from './rules.ts';

/** Relative links, anchors and links to this repository on GitHub resolve; other URLs are left for --live. */
export function checkLocalLinks(
  path: string,
  md: string,
  read: (file: string, ref?: string) => string | null,
  refs: string[],
): { problems: Problem[]; external: string[] } {
  const problems: Problem[] = [];
  const external: string[] = [];
  const selfUrl = `https://github.com/${SELF_REPO}`;
  for (const { target, no } of links(md)) {
    const at = `${path}:${no}`;
    const [noFrag, rawFrag = ''] = target.split('#');
    const frag = decodeURIComponent(rawFrag);
    let file: string;
    let ref: string | undefined;
    if (noFrag === selfUrl || noFrag === `${selfUrl}/`) {
      file = 'README.md';
    } else if (noFrag.startsWith(`${selfUrl}/actions/workflows/`)) {
      file = `.github/workflows/${noFrag.slice(`${selfUrl}/actions/workflows/`.length).split('/')[0]}`;
    } else if (/^https:\/\/github\.com\/[^/]+\/[^/]+\/(blob|tree)\//.test(noFrag) && noFrag.startsWith(`${selfUrl}/`)) {
      const rest = decodeURIComponent(noFrag.slice(selfUrl.length).replace(/^\/(blob|tree)\//, ''));
      ref = ['main', ...refs].sort((a, b) => b.length - a.length).find((r) => rest === r || rest.startsWith(`${r}/`));
      if (!ref) {
        problems.push(`${at}: ${target} names a branch this repository does not have`);
        continue;
      }
      file = rest.slice(ref.length + 1).replace(/\/$/, '') || '.';
      if (ref === 'main') ref = undefined;
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
      if (/^https?:/i.test(target)) external.push(target);
      else if (!/^mailto:/i.test(target)) problems.push(`${at}: unsupported link scheme ${target}`);
      continue;
    } else {
      file = noFrag
        ? posix.normalize(posix.join(posix.dirname(path), decodeURIComponent(noFrag))).replace(/\/$/, '')
        : path;
    }
    const content = read(file, ref);
    if (content === null) {
      problems.push(`${at}: ${target} points to a missing file ${file}${ref ? ` on ${ref}` : ''}`);
      continue;
    }
    if (frag && file.endsWith('.md') && !anchors(content).has(frag)) {
      problems.push(`${at}: ${target} points to a missing heading #${frag} in ${file}`);
    }
  }
  return { problems, external };
}

async function fetchText(
  url: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: string; url: string }> {
  let last: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': 'course-link-check', ...headers },
        redirect: 'follow',
        signal: AbortSignal.timeout(20_000),
      });
      const body = await res.text();
      // Retry 5xx and 429. A GitHub API rate limit is returned at once: waiting seconds does not lift it.
      const apiLimit = url.startsWith('https://api.github.com/') && /rate limit/i.test(body);
      if (res.status < 500 && (res.status !== 429 || apiLimit)) return { status: res.status, body, url: res.url };
      last = `HTTP ${res.status}`;
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, attempt * 2_000));
  }
  throw new Error(String(last));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function checkExternal(url: string): Promise<Problem | null> {
  const [base, frag] = url.split('#');
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  const api = async (path: string, accept = 'application/vnd.github+json') => {
    const res = await fetchText(`https://api.github.com${path}`, {
      accept,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    });
    // Without a token GitHub allows 60 requests an hour; a 403 then says nothing about the link itself.
    if ((res.status === 403 || res.status === 429) && /rate limit/i.test(res.body))
      throw new Error('GitHub API rate limit reached; set GH_TOKEN and run again');
    return res;
  };
  try {
    const gh = /^https:\/\/github\.com\/([^/]+)\/([^/]+)(\/.*)?$/.exec(base);
    if (gh) {
      // GitHub pages rate-limit runners and redirect guests to /login; the REST API answers the same questions.
      const [, owner, repo, rest = ''] = gh;
      if (rest === '/security/advisories/new') {
        const { status, body } = await api(`/repos/${owner}/${repo}/private-vulnerability-reporting`);
        return status === 200 && JSON.parse(body).enabled === true
          ? null
          : `${url}: private vulnerability reporting is off (HTTP ${status})`;
      }
      const file = /^\/(?:blob|tree)\/([^/]+)\/(.+)$/.exec(rest);
      if (file) {
        const { status, body } = await api(
          `/repos/${owner}/${repo}/contents/${file[2]}?ref=${file[1]}`,
          'application/vnd.github.raw',
        );
        if (status !== 200) return `${url}: GitHub API answered ${status}`;
        return frag && file[2].endsWith('.md') && !anchors(body).has(decodeURIComponent(frag))
          ? `${url}: no heading #${frag}`
          : null;
      }
      if (rest === '' || rest === '/') {
        const { status } = await api(`/repos/${owner}/${repo}`);
        return status === 200 ? null : `${url}: GitHub API answered ${status}`;
      }
    }
    let page = await fetchText(base);
    // The course site serves language stubs that move to ru/… by meta refresh and keep the anchor.
    for (let hop = 0; hop < 3 && page.status === 200; hop++) {
      const next = metaRefresh(page.body);
      if (!next) break;
      page = await fetchText(new URL(next, page.url).href);
    }
    if (page.status !== 200) return `${url}: HTTP ${page.status}`;
    if (/^https:\/\/github\.com\/login/.test(page.url)) return `${url}: GitHub asks to sign in`;
    if (frag && !new RegExp(`\\s(?:id|name)=["']?${escapeRe(frag)}["'\\s>]`).test(page.body)) {
      return `${url}: no element with id «${frag}» on the page`;
    }
    return null;
  } catch (e) {
    return `${url}: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export async function inBatches<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}
