import {
  DeviceLockService,
  type DeviceLockConfig,
  type DeviceLockServiceOptions
} from '../../src/application/device-lock-service.js';

const options: DeviceLockServiceOptions = {
  documentRef: document,
  windowRef: window,
  storage: localStorage,
  cryptoRef: crypto,
  notify: (message: string) => console.info(message)
};
const service = new DeviceLockService(options);
const config: DeviceLockConfig | null = service.config;
const configured: Promise<boolean> = service.configure('pin', '1234', 5);
const verified: Promise<boolean> = service.verify('1234');
void Promise.all([configured, verified, Promise.resolve(config)]);
service.start();
service.dispose();
