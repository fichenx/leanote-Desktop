/**
 * 全部笔记备份/恢复 (桌面版)
 * 一键备份全部笔记、图片、附件、笔记本结构, 一键恢复。
 */
define(function() {
	var backupService;

	var backup = {
		langs: {
			'en-us': {
				'backupAll': 'Backup all notes',
				'restoreAll': 'Restore from backup'
			},
			'zh-cn': {
				'backupAll': '备份全部笔记',
				'restoreAll': '恢复全部备份'
			},
			'zh-hk': {
				'backupAll': '備份全部筆記',
				'restoreAll': '恢復全部備份'
			}
		},

		getMsg: function(txt) {
			return Api.getMsg(txt, 'plugin.backup_leanote');
		},

		getService: function() {
			if (!backupService) {
				backupService = nodeRequire('./public/plugins/backup_leanote/backup');
			}
			return backupService;
		},

		onOpen: function() {
			var me = this;
			var gui = Api.gui;
			Api.addMoreMenu(new gui.MenuItem({
				label: me.getMsg('backupAll'),
				click: function() {
					setTimeout(function() {
						me.getService().exportAll();
					}, 100);
				}
			}));
			Api.addMoreMenu(new gui.MenuItem({
				label: me.getMsg('restoreAll'),
				click: function() {
					setTimeout(function() {
						me.getService().importAll();
					}, 100);
				}
			}));
		},
		onOpenAfter: function() {},
		onClose: function() {}
	};

	return backup;
});
