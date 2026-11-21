const { app, protocol } = require('electron');
var pathUtil = require('path');
var File = require('./file_main');

var leanoteProtocol = {
    destroy: function(callback) {
        protocol.unregisterProtocol('leanote', function() {
            callback();
        });
    },
    init: function() {
        // 先注销, 为了防止刷新
        // this.destroy(funciton () {
        let ok = protocol.registerFileProtocol('leanote', function(request, callback) {
            // console.log(request.url);
            var url = request.url;
            var ret = /fileId=([a-zA-Z0-9]{24})/.exec(url);
            if (ret && ret[1]) {
                var fileId = ret[1];
                // console.log('imageId: ' + fileId);

                File.getImage(ret[1], function(fileLocalPath) {
                    if (fileLocalPath) {
                        // console.log(fileId + ' : ' + fileLocalPath);
                        callback({ path: fileLocalPath });
                    } else {
                        console.log('取不到图片: ' + fileId);
                        callback();
                    }
                });
            } else {
                // js, 请求, 导出pdf
                // leanote://public/a.js
                console.log(url);
                var prefix = 'leanote://public';
                // leanote://public/libs/MathJax/MathJax.js?config=TeX-AMS_HTML Failed to load resource: net::ERR_FILE_NOT_FOUND
                if (url.substr(0, prefix.length) == prefix) {
                    // 安全修复：对路径做解码 + 规范化，拒绝目录穿越，
                    // 并确保最终文件仍位于应用目录内。
                    var rawPath = url.substr('leanote:/'.length);
                    // 去掉 query / hash
                    rawPath = rawPath.split('?')[0].split('#')[0];

                    var decodedPath;
                    try {
                        decodedPath = decodeURIComponent(rawPath);
                    } catch (e) {
                        console.error('非法的 leanote:// 路径: ' + url);
                        return callback();
                    }

                    // 先检查解码后的原始路径，防止 .. 被 normalize 折叠前逃逸
                    var decodedSegments = decodedPath.split(/[\\/]/);
                    if (decodedPath.indexOf('\0') >= 0 || decodedSegments.indexOf('..') >= 0) {
                        console.error('拒绝目录穿越的 leanote:// 路径: ' + url);
                        return callback();
                    }

                    var normalizedPath = pathUtil.normalize(decodedPath).replace(/\\/g, '/');

                    var basePath = pathUtil.resolve(app.getAppPath());
                    var filePath = pathUtil.resolve(basePath, normalizedPath.replace(/^\/+/, ''));
                    if (filePath !== basePath && filePath.indexOf(basePath + pathUtil.sep) !== 0) {
                        console.error('拒绝访问应用目录之外的路径: ' + url);
                        return callback();
                    }
                    callback({ path: filePath });
                }
            }
            // var url = request.url.substr(7);
            // callback({path: '/Users/life/Desktop/newicon/blog@2x.png'});
        });

        if (!ok) {
            console.error('Failed to register protocol')
        }
        // });
    }

}

module.exports = leanoteProtocol;