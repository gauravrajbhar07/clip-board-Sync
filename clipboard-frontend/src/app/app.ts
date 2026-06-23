import { Component } from '@angular/core';
import { ClipboardComponent } from './components/clipboard/clipboard';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [ClipboardComponent],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {}
