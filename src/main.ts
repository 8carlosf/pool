import { mount } from 'svelte'
import '@fontsource-variable/jost'
import App from './App.svelte'
import './app.css'

// The ball numbers are painted with this font, so it has to be ready first.
await document.fonts.load('700 100px "Jost Variable"')
export default mount(App, { target: document.getElementById('app')! })
