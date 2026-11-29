/**
 * 全部笔记备份/恢复 (桌面版)
 * 备份包与服务端 /api/backup 使用同一格式:
 *   leanote-backup.json  清单
 *   files/images/*       图片
 *   files/attachs/*      附件
 *   html/*.html          通用 HTML
 *   markdown/*.md        通用 Markdown
 */
var AdmZip = require('adm-zip');
var async = require('async');

var Backup = {
  safeName: function (s) {
    s = (s || '').replace(/[\\/:*?"<>|\r\n\t]+/g, '-').replace(/^\s+|\s+$/g, '');
    if (!s) { s = 'Untitled'; }
    return s.substring(0, 80);
  },

  iso: function (t) {
    if (!t) { return new Date().toISOString(); }
    var d = new Date(t);
    if (isNaN(d.getTime())) { d = new Date(); }
    return d.toISOString();
  },

  getTargetZip: function (defaultName, callback) {
    var po = Api.gui.dialog.showSaveDialog(Api.gui.getCurrentWindow(), {
      defaultPath: Api.getDefaultPath() + Api.commonService.getPathSep() + defaultName,
      filters: [{ name: 'Leanote Backup', extensions: ['zip'] }]
    });
    if (!po || typeof po !== 'object') { callback(null); return; }
    po.then(function (re) {
      if (!re || re.canceled || !re.filePath) { callback(null); return; }
      Api.saveLastPath(re.filePath.split(Api.commonService.getPathSep()).slice(0, -1).join(Api.commonService.getPathSep()));
      callback(re.filePath);
    }, function () { callback(null); });
  },

  getTargetLeanote: function (defaultName, callback) {
    var po = Api.gui.dialog.showSaveDialog(Api.gui.getCurrentWindow(), {
      defaultPath: Api.getDefaultPath() + Api.commonService.getPathSep() + defaultName,
      filters: [{ name: 'Leanote', extensions: ['leanote'] }]
    });
    if (!po || typeof po !== 'object') { callback(null); return; }
    po.then(function (re) {
      if (!re || re.canceled || !re.filePath) { callback(null); return; }
      Api.saveLastPath(re.filePath.split(Api.commonService.getPathSep()).slice(0, -1).join(Api.commonService.getPathSep()));
      callback(re.filePath);
    }, function () { callback(null); });
  },

  // 与移动端一致的时间格式 yyyy-MM-dd HH:mm:ss
  lnTime: function (t) {
    var d = t ? new Date(t) : new Date();
    if (isNaN(d.getTime())) { d = new Date(); }
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
      p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  },

  // .leanote 中的 type 为扩展名(不带点), 与移动端一致; 缺失时按 MIME 推断
  leanoteFileType: function (ext, mime) {
    var t = (ext || '').replace(/^\./, '').toLowerCase();
    if (t) { return t; }
    var map = {
      'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png',
      'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp',
      'image/svg+xml': 'svg'
    };
    return map[(mime || '').toLowerCase()] || 'png';
  },

  // 收集一篇笔记中的文件
  collectFiles: function (note, callback) {
    var me = this;
    var content = note.Content || '';
    var files = [];
    var seen = {};
    var jobs = [];

    function addJob(fileId, isAttach, title) {
      if (!fileId || seen[fileId]) { return; }
      seen[fileId] = true;
      jobs.push({ fileId: fileId, isAttach: isAttach, title: title || '' });
    }

    // 图片
    var imgPrefix = Api.evtService.getImageLocalUrlPrefix();
    var imgReg = new RegExp('fileId=([0-9a-zA-Z]{24})', 'g');
    var m;
    var idx = content.indexOf(imgPrefix);
    while (idx >= 0) {
      var seg = content.substring(idx, idx + 80);
      var mm = /fileId=([0-9a-zA-Z]{24})/.exec(seg);
      if (mm) { addJob(mm[1], false, ''); }
      idx = content.indexOf(imgPrefix, idx + imgPrefix.length);
    }
    // 附件
    var atPrefix = Api.evtService.getAttachLocalUrlPrefix();
    idx = content.indexOf(atPrefix);
    while (idx >= 0) {
      var seg2 = content.substring(idx, idx + 80);
      var mm2 = /fileId=([0-9a-zA-Z]{24})/.exec(seg2);
      if (mm2) { addJob(mm2[1], true, ''); }
      idx = content.indexOf(atPrefix, idx + atPrefix.length);
    }
    // 笔记附件列表
    var attachs = note.Attachs || [];
    for (var i = 0; i < attachs.length; ++i) {
      if (attachs[i].FileId) {
        addJob(attachs[i].FileId, true, attachs[i].Title || '');
      }
    }

    async.eachSeries(jobs, function (job, cb) {
      // 附件与图片分属不同库, 必须分别查询, 否则附件会被静默丢失
      var lookup = job.isAttach ? Api.fileService.getAttachInfo : Api.fileService.getImageInfo;
      if (!lookup) { return cb(); }
      try {
        lookup.call(Api.fileService, job.fileId, function (ok, doc) {
          if (!doc || !doc.Path) { return cb(); }
          var b64 = Api.fileService.getFileBase64AndMd5(doc.Path);
          if (b64) {
            files.push({
              kind: job.isAttach ? 'attach' : 'image',
              fileId: job.fileId,
              noteId: job.isAttach ? note.NoteId : '',
              title: doc.Title || job.title,
              type: doc.Type || '',
              base64: b64.base64,
              ext: (doc.Path.match(/\.[a-zA-Z0-9]+$/) || [''])[0]
            });
          }
          cb();
        });
      } catch (e) {
        console.error('collectFiles lookup error', job.fileId, e);
        cb();
      }
    }, function () {
      callback(files);
    });
  },

  exportAll: function () {
    var me = this;
    Api.loading.show('正在备份全部笔记...', { hasProgress: true, isLarge: true });
    Api.loading.setProgress(1);
    Api.notebookService.getNotebooks(function (notebooks) {
      if (!notebooks) { Api.loading.hide(); return; }
      Api.loading.setMsg('正在收集笔记本结构...');
      Api.noteService.getNotes('', function (notes) {
        if (!notes) { notes = []; }
        Api.noteService.getTrashNotes(function (trashNotes) {
          if (trashNotes && trashNotes.length) {
            notes = notes.concat(trashNotes);
          }
          try { exportNotes(notebooks, notes); }
          catch (e) { Api.loading.hide(); alert('备份失败: ' + e.message); }
        });
      });
    });

    function exportNotes(notebooks, notes) {
      var manifest = {
        format: 'leanote-backup',
        version: 2,
        app: 'leanote.desktop.app.' + process.platform,
        exportDate: new Date().toISOString(),
        userId: Api.userService.getCurActiveUserId ? Api.userService.getCurActiveUserId() : '',
        username: Api.userService.username || '',
        email: Api.userService.email || '',
        notebooks: [],
        notes: [],
        files: []
      };
      for (var i = 0; i < notebooks.length; ++i) {
          var nb = notebooks[i];
          manifest.notebooks.push({
            notebookId: nb.NotebookId,
            parentNotebookId: nb.ParentNotebookId || '',
            title: nb.Title,
            seq: nb.Seq || 0,
            isBlog: !!nb.IsBlog,
            isTrash: !!nb.IsTrash,
            createdTime: me.iso(nb.CreatedTime),
            updatedTime: me.iso(nb.UpdatedTime)
          });
        }

        var zip = new AdmZip();
        var total = notes.length;
        var idx = 0;
        Api.loading.setMsg('正在备份笔记 (0/' + total + ')');
        Api.loading.setProgressRate('0/' + total);
        async.eachSeries(notes, function (note, cb) {
          me.collectFiles(note, function (files) {
            try {
            var content = note.Content || '';
            // 内容中的文件链接改成 leanote:// 协议, 保证可跨设备恢复
            for (var f = 0; f < files.length; ++f) {
              var file = files[f];
              content = content.replace(new RegExp(Api.evtService.getImageLocalUrlPrefix().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\?fileId=' + file.fileId, 'g'), 'leanote://file/getImage?fileId=' + file.fileId);
              content = content.replace(new RegExp(Api.evtService.getAttachLocalUrlPrefix().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\?fileId=' + file.fileId, 'g'), 'leanote://file/getAttach?fileId=' + file.fileId);
            }
            manifest.notes.push({
              noteId: note.NoteId,
              notebookId: note.NotebookId,
              title: note.Title,
              tags: note.Tags || [],
              isMarkdown: !!note.IsMarkdown,
              isBlog: !!note.IsBlog,
              isTrash: !!note.IsTrash,
              content: content,
              createdTime: me.iso(note.CreatedTime),
              updatedTime: me.iso(note.UpdatedTime)
            });
            for (var k = 0; k < files.length; ++k) {
              var file2 = files[k];
              var zipPath = 'files/' + (file2.kind === 'attach' ? 'attachs/' : 'images/') + file2.fileId + file2.ext;
              try {
                zip.addFile(zipPath, new Buffer(file2.base64, 'base64'));
                manifest.files.push({
                  kind: file2.kind,
                  fileId: file2.fileId,
                  noteId: file2.noteId,
                  title: file2.title,
                  type: file2.type,
                  zipPath: zipPath,
                  createdTime: new Date().toISOString()
                });
              } catch (e) {}
            }
            // 通用格式
            var base = me.safeName(note.Title) + '-' + note.NoteId;
            try {
              if (note.IsMarkdown) {
                zip.addFile('markdown/' + base + '.md', new Buffer(content, 'utf8'));
              } else {
                var html = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + (note.Title || '') + '</title></head><body>' + content + '</body></html>';
                zip.addFile('html/' + base + '.html', new Buffer(html, 'utf8'));
              }
            } catch (e) {}
            } catch (e) {
              console.error('backup note error', note && note.NoteId, e);
            }
            idx++;
            Api.loading.setMsg('正在备份笔记 (' + idx + '/' + total + '): ' + ((note && note.Title) || ''));
            Api.loading.setProgressRate(idx + '/' + total);
            Api.loading.setProgress(total > 0 ? Math.round(100 * idx / total) : 100);
            cb();
          });
        }, function () {
          try {
            Api.loading.setMsg('正在写入备份文件, 请稍候...');
            Api.loading.setProgress(100);
            zip.addFile('leanote-backup.json', new Buffer(JSON.stringify(manifest, null, 2), 'utf8'));
            me.getTargetZip('leanote-backup-' + new Date().toISOString().replace(/[:T]/g, '-').substring(0, 19) + '.zip', function (target) {
              try {
                if (!target) { Api.loading.hide(); return; }
                zip.writeZip(target);
                Api.loading.hide();
                Notify.show({ title: 'Info', body: '备份完成: ' + target });
              } catch (e) {
                Api.loading.hide();
                alert('备份失败: ' + e.message);
              }
            });
          } catch (e) {
            Api.loading.hide();
            alert('备份失败: ' + e.message);
          }
        });
    }
  },

  importAll: function () {
    var me = this;
    var po = Api.gui.dialog.showOpenDialog(Api.gui.getCurrentWindow(), {
      properties: ['openFile'],
      filters: [{ name: 'Leanote Backup', extensions: ['zip'] }]
    });
    if (!po || typeof po !== 'object') { return; }
    po.then(function (re) {
      if (!re || re.canceled || !re.filePaths || re.filePaths.length < 1) { return; }
      var zip;
      try {
        zip = new AdmZip(re.filePaths[0]);
        var entry = zip.getEntry('leanote-backup.json');
        if (!entry) { alert('不是有效的 Leanote 备份包'); return; }
        var manifest = JSON.parse(zip.readAsText(entry));
        if (manifest.format !== 'leanote-backup') { alert('不是有效的 Leanote 备份包'); return; }
      } catch (e) {
        alert('读取备份包失败: ' + e.message);
        return;
      }

      Api.loading.show('正在恢复全部笔记...', { hasProgress: true, isLarge: true });
      Api.loading.setProgress(1);
      Api.loading.setMsg('正在创建笔记本结构...');
      Api.loading.setProgressRate('0/' + ((manifest.notes || []).length));

      // 1. 笔记本
      var old2new = {};
      var pending = (manifest.notebooks || []).slice();
      function createNotebooks(done) {
        var next = [];
        var progress = false;
        async.eachSeries(pending, function (nb, cb) {
          if (nb.parentNotebookId && !old2new[nb.parentNotebookId]) {
            next.push(nb);
            return cb();
          }
          var newId = Api.commonService.objectId();
          var parent = nb.parentNotebookId ? old2new[nb.parentNotebookId] : '';
          Api.notebookService.addNotebook(newId, nb.title || 'Imported', parent, function (doc) {
            if (doc) { old2new[nb.notebookId] = newId; }
            cb();
          });
        }, function () {
          pending = next;
          if (pending.length === 0) { return done(); }
          createNotebooks(done);
        });
      }

      createNotebooks(function () {
        Api.loading.setMsg('正在恢复笔记 (0/' + ((manifest.notes || []).length) + ')');
        // 2. 默认笔记本
        var defaultNotebookId = '';
        for (var k in old2new) { defaultNotebookId = old2new[k]; break; }
        var notes = manifest.notes || [];
        var files = manifest.files || [];
        var fileMap = {};
        for (var i = 0; i < files.length; ++i) { fileMap[files[i].fileId] = files[i]; }

        var importService = nodeRequire('./public/plugins/import_leanote/import');
        var n = 0;
        async.eachSeries(notes, function (bn, cb) {
          var notebookId = old2new[bn.notebookId] || defaultNotebookId;
          var noteFiles = [];
          var content = bn.content || '';
          // 找出内容中引用的文件, 从 zip 读 base64
          var re = /leanote:\/\/file\/get(Image|Attach)\?fileId=([0-9a-zA-Z]{24})/g;
          var m;
          var used = {};
          while ((m = re.exec(content)) !== null) {
            var fid = m[2];
            if (used[fid] || !fileMap[fid] || !fileMap[fid].zipPath) { continue; }
            used[fid] = true;
            var zf = zip.getEntry(fileMap[fid].zipPath);
            if (!zf) { continue; }
            noteFiles.push({
              fileId: fid,
              base64: zip.readFile(zf).toString('base64'),
              md5: '',
              type: (fileMap[fid].type || ''),
              title: fileMap[fid].title || '',
              isAttach: m[1] === 'Attach',
              createdTime: bn.createdTime
            });
          }
          // 附件列表中但正文未引用的也带上
          for (var j = 0; j < files.length; ++j) {
            if (files[j].kind === 'attach' && files[j].noteId === bn.noteId && !used[files[j].fileId] && files[j].zipPath) {
              var zf2 = zip.getEntry(files[j].zipPath);
              if (zf2) {
                used[files[j].fileId] = true;
                noteFiles.push({
                  fileId: files[j].fileId,
                  base64: zip.readFile(zf2).toString('base64'),
                  md5: '',
                  type: files[j].type || '',
                  title: files[j].title || '',
                  isAttach: true,
                  createdTime: bn.createdTime
                });
              }
            }
          }
          importService.parseNote(notebookId, {
            title: bn.title,
            content: content,
            tags: bn.tags || [],
            isMarkdown: bn.isMarkdown,
            createdTime: bn.createdTime,
            updatedTime: bn.updatedTime,
            files: noteFiles
          }, function (note) {
            if (note) { n++; }
            Api.loading.setMsg('正在恢复笔记 (' + n + '/' + notes.length + '): ' + (bn.title || ''));
            Api.loading.setProgressRate(n + '/' + notes.length);
            Api.loading.setProgress(notes.length > 0 ? Math.round(100 * n / notes.length) : 100);
            cb();
          }, { preserveFormat: true });
        }, function () {
          Api.loading.hide();
          Notify.show({ title: 'Info', body: '恢复完成, 共 ' + n + ' 篇笔记' });
        });
      });
    });
  },

  // 导出全部笔记为单个 .leanote 文件 (与移动端/网页版互通)
  exportLeanoteAll: function () {
    var me = this;
    Api.loading.show('正在导出全部笔记 (.leanote)...', { hasProgress: true, isLarge: true });
    Api.loading.setProgress(1);
    Api.loading.setProgressRate('0/0');

    Api.noteService.getNotes('', function (notes) {
      if (!notes) { notes = []; }
      var total = notes.length;
      var doc = {
        exportDate: me.lnTime(),
        app: 'leanote.desktop.app.' + process.platform,
        apiVersion: '0.1',
        notes: []
      };
      var i = 0;
      Api.loading.setMsg('正在导出笔记 (0/' + total + ')');
      Api.loading.setProgressRate('0/' + total);

      async.eachSeries(notes, function (note, cb) {
        me.collectFiles(note, function (files) {
          try {
            var content = note.Content || '';
            var fileArr = [];
            for (var f = 0; f < files.length; ++f) {
              var file = files[f];
              var isAttach = file.kind === 'attach';
              // 正文中的本地链接改写为 leanote:// 协议
              content = content.split(Api.evtService.getImageLocalUrlPrefix() + '?fileId=' + file.fileId)
                .join('leanote://file/getImage?fileId=' + file.fileId);
              content = content.split(Api.evtService.getAttachLocalUrlPrefix() + '?fileId=' + file.fileId)
                .join('leanote://file/getAttach?fileId=' + file.fileId);
              if (isAttach) {
                content = content.split('leanote://file/getImage?fileId=' + file.fileId)
                  .join('leanote://file/getAttach?fileId=' + file.fileId);
              }
              fileArr.push({
                fileId: file.fileId,
                base64: file.base64,
                md5: '',
                type: me.leanoteFileType(file.ext, file.type),
                title: file.title,
                isAttach: isAttach,
                createdTime: me.lnTime(note.CreatedTime)
              });
            }
            doc.notes.push({
              title: note.Title || '',
              content: content,
              tags: note.Tags || [],
              isMarkdown: !!note.IsMarkdown,
              createdTime: me.lnTime(note.CreatedTime),
              updatedTime: me.lnTime(note.UpdatedTime),
              files: fileArr
            });
          } catch (e) {
            console.error('export leanote note error', note && note.NoteId, e);
          }
          i++;
          Api.loading.setMsg('正在导出笔记 (' + i + '/' + total + '): ' + ((note && note.Title) || ''));
          Api.loading.setProgressRate(i + '/' + total);
          Api.loading.setProgress(total > 0 ? Math.round(100 * i / total) : 100);
          cb();
        });
      }, function () {
        try {
          Api.loading.setMsg('正在写入 .leanote 文件, 请稍候...');
          Api.loading.setProgress(100);
          var name = 'leanote-notes-' + new Date().toISOString().replace(/[:T]/g, '-').substring(0, 19) + '.leanote';
          me.getTargetLeanote(name, function (target) {
            if (!target) { Api.loading.hide(); return; }
            try {
              Api.commonService.writeFile(target, JSON.stringify(doc, null, 2));
              Api.loading.hide();
              Notify.show({ title: 'Info', body: '导出完成, 共 ' + doc.notes.length + ' 篇笔记: ' + target });
            } catch (e) {
              Api.loading.hide();
              alert('导出失败: ' + e.message);
            }
          });
        } catch (e) {
          Api.loading.hide();
          alert('导出失败: ' + e.message);
        }
      });
    });
  },

  // 导入单个 .leanote 文件中的全部笔记 (新建 "Leanote 导入" 笔记本)
  importLeanoteAll: function () {
    var me = this;
    var po = Api.gui.dialog.showOpenDialog(Api.gui.getCurrentWindow(), {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Leanote', extensions: ['leanote'] }]
    });
    if (!po || typeof po !== 'object') { return; }
    po.then(function (re) {
      if (!re || re.canceled || !re.filePaths || re.filePaths.length < 1) { return; }
      var docs = [];
      for (var f = 0; f < re.filePaths.length; ++f) {
        try {
          var json = JSON.parse(Api.NodeFs.readFileSync(re.filePaths[f]));
          if (json && json.notes && json.notes.length) {
            docs.push(json.notes);
          }
        } catch (e) {
          alert('读取失败: ' + re.filePaths[f] + '\n' + e.message);
        }
      }
      var notes = [];
      for (var d = 0; d < docs.length; ++d) {
        notes = notes.concat(docs[d]);
      }
      if (!notes.length) { alert('没有可导入的笔记'); return; }

      Api.loading.show('正在导入全部笔记 (.leanote)...', { hasProgress: true, isLarge: true });
      Api.loading.setProgress(1);
      Api.loading.setMsg('正在创建笔记本...');
      Api.loading.setProgressRate('0/' + notes.length);

      Api.notebookService.addNotebook(Api.commonService.objectId(), 'Leanote 导入', '', function (nb) {
        if (!nb || !nb.NotebookId) {
          Api.loading.hide();
          alert('创建笔记本失败');
          return;
        }
        var importService = nodeRequire('./public/plugins/import_leanote/import');
        var n = 0;
        async.eachSeries(notes, function (note, cb) {
          importService.parseNote(nb.NotebookId, note, function (inserted) {
            if (inserted) {
              n++;
              try {
                if (typeof Note !== 'undefined' && Note.addSync) { Note.addSync([inserted]); }
              } catch (e) {}
            }
            Api.loading.setMsg('正在导入笔记 (' + n + '/' + notes.length + '): ' + (note.title || ''));
            Api.loading.setProgressRate(n + '/' + notes.length);
            Api.loading.setProgress(notes.length > 0 ? Math.round(100 * n / notes.length) : 100);
            cb();
          });
        }, function () {
          Api.loading.hide();
          Notify.show({ title: 'Info', body: '导入完成, 共 ' + n + ' 篇笔记' });
        });
      });
    }, function (err) { alert(err); });
  }
};

module.exports = Backup;
