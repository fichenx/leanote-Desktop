// var app = require('electron').app;  // Module to control application life.
const {app, BrowserWindow, crashReporter, Tray, Menu, shell, ipcMain: ipc, nativeImage} = require('electron');
var fs = require('fs');
var path = require('path');
var pdfMain = require('./src/pdf_main');
var appIcon;

// 通过 fs 读取再解码成 NativeImage。
// 注意：打包后资源在 app.asar 内，而图标等原生接口无法直接读取 asar 路径，
// 传路径会静默失败并回退成 Electron 默认图标（任务栏显示原子图标就是这个原因）。
function loadNativeIcon(relPath) {
  try {
    var img = nativeImage.createFromBuffer(fs.readFileSync(path.join(__dirname, relPath)));
    if (img && !img.isEmpty()) {
      return img;
    }
  } catch (e) {
    console.error('load icon failed: ' + relPath, e);
  }
  return null;
}
// 所有窗口共用同一个应用图标, 否则新开的登录/子窗口会退回 Electron 默认图标
var APP_ICON = loadNativeIcon('public/images/logo/leanote.png') ||
  loadNativeIcon('public/images/ico/app.ico') ||
  path.join(__dirname, 'public/images/ico/app.ico');

// 安全修复：拦截页面跳转与新窗口，外链只交给系统浏览器打开，
// 避免 target=_blank 或重定向在应用内打开远程页面（渲染层带 Node 权限）。
function hardenWindow(win) {
  if (!win || !win.webContents) {
    return;
  }
  win.webContents.on('will-navigate', function (e, url) {
    if (url.indexOf('file://') !== 0) {
      e.preventDefault();
      if (/^https?:\/\//i.test(url)) {
        shell.openExternal(url);
      }
    }
  });
  if (win.webContents.setWindowOpenHandler) {
    win.webContents.setWindowOpenHandler(function (details) {
      if (/^https?:\/\//i.test(details.url)) {
        shell.openExternal(details.url);
      }
      return { action: 'deny' };
    });
  }
}

// Report crashes to our server.
// 安全修复：不再自动上传崩溃转储（可能包含笔记内容等隐私数据），
// 改为仅本地收集，待用户显式同意后再提交。
crashReporter.start({
  productName: 'Leanote',
  companyName: 'Leanote',
  submitURL: 'https://leanote.com/leanote-desktop/crash-reporter',
  autoSubmit: false
});

require('@electron/remote/main').initialize()

// 固定 userData 目录, 避免安装包显示名变化后用户数据(会话/缓存)被迁移丢失
try {
  app.setPath('userData', path.join(app.getPath('appData'), 'Leanote-Desktop'));
} catch (e) {
  console.error('setPath userData error', e);
}

// Keep a global reference of the window object, if you don't, the window will
// be closed automatically when the javascript object is GCed.
var mainWindow = null;

if (!app.makeSingleInstance) {
  app.allowRendererProcessReuse = true

  // single instance
  const gotTheLock = app.requestSingleInstanceLock()
  if (!gotTheLock) {
    console.log("gotTheLock is false, another instance is running")
    app.quit()
  } else {
    app.on('second-instance', (event, commandLine, workingDirectory) => {
      if (mainWindow) {
        mainWindow.show();
        if (mainWindow.isMinimized()) {
          mainWindow.restore();
        }
        mainWindow.focus();
      }
    })
  }
}
else {
  // single instance
  const shouldQuit = app.makeSingleInstance((commandLine, workingDirectory) => {
    // Someone tried to run a second instance, we should focus our window.
    if (mainWindow) {
      mainWindow.show();
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  })

  if (shouldQuit) {
    app.quit()
  }
}

// Quit when all windows are closed.
app.on('window-all-closed', function() {
  // if (process.platform != 'darwin')
    app.quit();
});

// 仅MAC
// 避免可以启动多个app
app.on('open-file', function(e) {
  // console.log('reopen');
  if(mainWindow) {
    mainWindow.show();
    mainWindow.focus();
  } else {
    openIt();
  }
});

// 仅MAC
// var appIsReady = false;
app.on('activate', function() {
  console.log('activate');
  if(mainWindow) {
    mainWindow.show();
  }
  else {
    // 有时, 重启电脑会出现这种情况
    // Cannot create BrowserWindow before app is ready
    // 很可能app.on('ready')还没有出现, 但是ready后肯定有mainWindow了
    // 所以, 这一段注释掉
    // openIt();
  }
});

// DB
var DB = {
  init: function () {
    var me = this;
    var db = require('./src/db_main');

    // 前端发来消息
    // m = {token: token, method: 'insert, findOne', dbname: 'notes', params: {username: "life"}};
    ipc.on('db-exec', function(event, m) {
      // me._token2Sender[m.token] = event.sender;
      db.exec(m, function (ret) {
        // console.log('main called ret:');
        // console.log(ret);
        if (ret && ret.ret) {
          ret.ret = JSON.stringify(ret.ret);
        }
        event.sender.send('db-exec-ret', ret);
      });
    });

    /**
     * 前端发消息过来说可以初始化了
     * @param  {<Event>} event
     * @param  {Object} params {
        curUser: <User> 是当前用户
        dbPath: string 是用户的dbPath
        dataBasePath: string 所有数据的基地址
     * }
     */
    ipc.on('db-init', function (event, params) {
      db.init(params.curUser, params.dbPath, params.dataBasePath);
    });
  }
};

// This method will be called when Electron has done everything
// initialization and ready for creating browser windows.
app.on('ready', openIt);

function removeEvents (win) {
  win.removeAllListeners('closed');
  win.removeAllListeners('focus');
  win.removeAllListeners('blur');
  win.removeAllListeners('close');
}

function close (e, force) {
  console.log('close:', force);
  if (mainWindow) {
    mainWindow.hide();
    e && e.preventDefault();
    mainWindow.webContents.send('closeWindow');
  } else {
    app.quit();
  }
}

function bindEvents (win) {
  mainWindow = win;

  // Emitted when the window is closed.
  win.on('closed', function() {
    console.log('closed');
    // Dereference the window object, usually you would store windows
    // in an array if your app supports multi windows, this is the time
    // when you should delete the corresponding element.
    win = null;
  });

  win.on('focus', function() {
    console.log('focus');
    // ipc.send('focusWindow'); mainProcess没有该方法
    if(win && win.webContents)
      win.webContents.send('focusWindow');
  });
  win.on('blur', function() {
    console.log('blur');
    if(win && win.webContents)
      win.webContents.send('blurWindow');
  });
  
  // 以前的关闭是真关闭, 现是是假关闭了
  // 关闭,先保存数据
  win.on('close', function(e) {
    // windows支持tray, 点close就是隐藏
    if (process.platform.toLowerCase().indexOf('win') === 0) { // win32
      win.hide();
      e.preventDefault();
      return;
    }

    // mac 在docker下quit;
    // linux直接点x linux不支持Tray
    close(e, false);
  });

}

function openIt() {
  // Windows 任务栏图标/分组依赖 AppUserModelID, 必须与 electron-builder 的 appId 一致
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.leanote.desktop');
  }

  // 数据库
  DB.init();

  // 协议
  var leanoteProtocol = require('./src/leanote_protocol');
  leanoteProtocol.init();

  // Create the browser window.
  mainWindow = new BrowserWindow({
      width: 1050,
      height: 595,
      frame: process.platform != 'darwin',
      transparent: false,
      autoHideMenuBar: true,
      icon: APP_ICON,
      webPreferences: {
        nodeIntegration: true,
        contextIsolation: false, // https://github.com/electron/electron/issues/27961
        enableRemoteModule: true
      }
    }
  );

  console.log('load: file://' + __dirname + '/note.html');

  // and load the index.html of the app.
  mainWindow.loadURL('file://' + __dirname + '/note.html');

  bindEvents(mainWindow);
  hardenWindow(mainWindow);

  // 前端发来可以关闭了
  ipc.on('quit-app', function(event, arg) {
    console.log('get quit-app request');
    if (mainWindow) {
      mainWindow.destroy();
      mainWindow = null;
    } else {
      app.quit();
    }
  });

  // open login.html and note.html
  // 安全修复：渲染层只能打开白名单内的内置页面，且不再把渲染层传入的对象
  // 直接当作 BrowserWindow 参数（可被用于任意 html 路径 / 任意窗口配置）。
  const ALLOWED_PAGES = ['note.html', 'login.html'];
  const APP_DIR = path.resolve(__dirname);

  function parseOpenUrlArg(arg) {
    if (!arg || typeof arg !== 'object') {
      return null;
    }

    var html = typeof arg.html === 'string' ? arg.html : '';
    var sepIndex = html.search(/[?#]/);
    var pageName = sepIndex >= 0 ? html.slice(0, sepIndex) : html;
    var query = sepIndex >= 0 ? html.slice(sepIndex) : '';

    if (ALLOWED_PAGES.indexOf(pageName) < 0) {
      return null;
    }

    var pagePath = path.resolve(APP_DIR, pageName);
    // 再次确认最终路径确实位于应用目录内
    if (pagePath.indexOf(APP_DIR + path.sep) !== 0) {
      return null;
    }

    function num(value, defaultValue) {
      return typeof value === 'number' && isFinite(value) ? value : defaultValue;
    }

    var options = {
      width: num(arg.width, 1050),
      height: num(arg.height, 595),
      frame: arg.frame !== false,
      transparent: false,
      resizable: arg.resizable !== false,
      show: arg.show !== false,
      autoHideMenuBar: true,
      icon: APP_ICON,
      webPreferences: {
        // TODO(security): 渲染层（note.html / login.html）目前仍依赖 Node 能力，
        // 这里沿用与主窗口一致的固定配置，不再接受渲染层传入的 webPreferences；
        // 待渲染层移除对 require 的依赖后再关闭 nodeIntegration。
        nodeIntegration: true,
        contextIsolation: false,
        enableRemoteModule: true
      }
    };

    return { pagePath: pagePath, query: query, options: options };
  }

  ipc.on('openUrl', function(event, arg) {
    console.log('openUrl', arg);

    var target = parseOpenUrlArg(arg);
    if (!target) {
      console.error('拒绝打开非白名单页面: ', arg && arg.html);
      return;
    }

    var everWindow = mainWindow;
    var win2 = new BrowserWindow(target.options);
    win2.loadURL('file://' + target.pagePath + target.query);
    hardenWindow(win2);
    mainWindow = win2;

    // remove all events then close it
    removeEvents(everWindow);
    everWindow.close();

    if (target.pagePath.indexOf('note.html') >= 0) {
      bindEvents(mainWindow)
    }
  });

  pdfMain.init();

  function show () {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.restore();
      mainWindow.focus();
      mainWindow.webContents.send('focusWindow');
    } else {
      app.quit();
    }
  }

  // tray只要实例化一次
  // tray在windows下可能会有两个, 原因不明, 当注销后再启动
  var trayShowed = false;
  ipc.on('show-tray', function(event, arg) {
    if (trayShowed) {
      return;
    }
    trayShowed = true;

    if (process.platform == 'linux') {
      return;
    }

    console.log('show tray')

    // 托盘图标同样不能用 asar 路径, 先读成 NativeImage
    var trayIcon = loadNativeIcon('public/images/tray/' + (process.platform == 'darwin' ? 'trayTemplate.png' : 'tray.png'));
    appIcon = new Tray(trayIcon || (__dirname + '/public/images/tray/' + ( process.platform == 'darwin' ? 'trayTemplate.png' : 'tray.png')))
    var contextMenu = Menu.buildFromTemplate([
      {
        label: arg.Open, click: function () {
          show();
        }
      },
      {
        label: arg.Close, click: function () {
          close(null, true);
        }
      },
    ]);
    appIcon.setToolTip('Leanote');
    // appIcon.setTitle('Leanote');
    // appIcon.setContextMenu(contextMenu);

    appIcon.on('click', function (e) {
      show();
      // e.preventDefault();
    });
    appIcon.on('right-click', function () {
      appIcon.popUpContextMenu(contextMenu);
    });

  });

}
