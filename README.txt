KeepAwake desktop project

1. Back up your current KeepAwake project.
2. Copy these four files into your existing project folder, replacing index.html, main.js, preload.js and package.json.
3. Keep your existing package-lock.json only if npm install completes normally; otherwise delete it and run npm install.
4. In the project folder run: npm install
5. Run: npm start
6. Test all duration choices, minimizing the app, and stopping manually.
7. When everything works, run: npm run build

The original web app layout and styling are preserved in index.html. The old style.css and script.js are not needed because the original page contains its CSS and app logic inline.
