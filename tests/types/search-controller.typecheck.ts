import {
  SearchController,
  type SearchControllerOptions,
  type SearchWindow
} from '../../src/application/search-controller.js';

const windowRef = window as SearchWindow;
const options: SearchControllerOptions = {
  client: {},
  documentRef: document,
  windowRef,
  openPage: (title, html) => {
    const page = document.createElement('section');
    page.dataset.title = title;
    page.innerHTML = html;
    return page;
  },
  getUser: () => ({ id: 'search-user' })
};
const controller = new SearchController(options);
controller.setKind('groups');
controller.schedule(0);
void controller.run();
controller.dispose();
