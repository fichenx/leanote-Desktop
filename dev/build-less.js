'use strict';

// 编译 public/themes 与 public/css 下的 less 为 css。
// 仓库 .gitignore 忽略了这些生成的 css，而打包必须带上它们，
// 否则客户端界面完全没有样式（布局错乱、控件丢失）。
// 原 dev/gulpfile.js 依赖 gulp 3，无法在 Node 18+ 运行，这里直接用 less 编译。

const fs = require('fs');
const path = require('path');
const less = require('less');

const root = path.resolve(__dirname, '..');
const targets = [];

function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const stat = fs.statSync(p);
    if (stat.isDirectory()) {
      // includes 下都是被 @import 的片段，不单独编译
      if (name === 'includes' || name === 'node_modules') {
        continue;
      }
      walk(p);
    } else if (name.endsWith('.less')) {
      targets.push(p);
    }
  }
}

walk(path.join(root, 'public/themes'));
walk(path.join(root, 'public/css'));

(async () => {
  for (const file of targets) {
    const out = file.replace(/\.less$/, '.css');
    try {
      const result = await less.render(fs.readFileSync(file, 'utf8'), {
        filename: file,
        paths: [path.dirname(file)],
        javascriptEnabled: true,
        compress: true
      });
      fs.writeFileSync(out, result.css);
      console.log('less -> ' + path.relative(root, out));
    } catch (e) {
      console.error('编译失败: ' + path.relative(root, file) + ' ' + e.message);
      process.exitCode = 1;
    }
  }
})();
