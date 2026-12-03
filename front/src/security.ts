import { enroll } from './passkeys.ts';

document.querySelector('#register')!.addEventListener('click', () => enroll(document.querySelector<HTMLElement>('#recover')!, document.querySelector('#message')!));
