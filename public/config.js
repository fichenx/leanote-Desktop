var Config = {
    "plugins": [
        "theme",
        "import_leanote",
        "import_evernote",
        "import_html",
        "export_pdf",
        "export_html",
        "export_leanote",
        "export_evernote",
        "backup_leanote",
        "langs",
        "accounts"
    ],
    "langs": [
        {
            "filename": "en-us",
            "name": "English"
        },
        {
            "filename": "de-de",
            "name": "Deutsch"
        },
        {
            "filename": "zh-cn",
            "name": "简体中文"
        },
        {
            "filename": "zh-hk",
            "name": "繁体中文"
        },
        {
            "filename": "ja-jp",
            "name": "日本語"
        }
    ],
    "lang": "",
    "theme": "",
    "view": "snippet"
};

// 读取用户目录下的配置覆盖。
// 安装目录（app.asar）是只读的，主题 / 语言等设置必须存到用户目录，
// 否则每次重启都会回落到这里写的默认值（之前主题总变成“鹅卵石”就是这个原因）。
(function () {
    try {
        var fs = require('fs');
        var dir;
        try {
            dir = require('@electron/remote').app.getPath('appData') + '/leanote';
        } catch (e) {
            dir = (process.env.APPDATA || '') + '/leanote';
        }
        var saved = JSON.parse(fs.readFileSync(dir + '/config.json', 'utf8'));
        for (var k in saved) {
            if (saved.hasOwnProperty(k)) {
                Config[k] = saved[k];
            }
        }
    } catch (e) {}
})();