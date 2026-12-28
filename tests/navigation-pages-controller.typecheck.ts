import { NavigationPagesController } from '../src/application/navigation-pages-controller.ts';
import type { NavigationPagesControllerOptions, NavigationPageTile } from '../src/application/navigation-pages-controller.ts';
const tile: NavigationPageTile = { action: 'rimOpenFinance', title: 'Финансы', sub: 'Счета и переводы' };
const options: NavigationPagesControllerOptions = { openPage: (title: string, html: string) => { void title; void html; }, setNavActive: (id: string) => { void id; } };
const navigation = new NavigationPagesController(options);
void tile;
navigation.openMore();
navigation.openTools();
