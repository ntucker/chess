import { BASE_PATH } from '@/files/basePath';

/** Loads the page again, from the site's newest build. */
export function reload() {
  location.reload();
}

/** Loads the home page afresh, from the site's newest build: a reload, which skips a cached page. */
export function reloadHome() {
  history.replaceState(null, '', `${BASE_PATH}/`);
  reload();
}
