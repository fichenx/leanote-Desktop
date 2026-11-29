/**
 * 全部笔记备份/恢复 + 全部笔记导入导出 (桌面版)
 * 一键备份全部笔记、图片、附件、笔记本结构, 一键恢复;
 * 并可导出为单个 .leanote 文件 / 从 .leanote 导入全部笔记, 与移动端/网页版互通。
 */
define(function() {
	var backupService;

	var backup = {
		langs: {
			'en-us': {
				'backupAll': 'Backup all notes',
				'restoreAll': 'Restore from backup',
				'exportAllLeanote': 'Export all notes (.leanote)',
				'importAllLeanote': 'Import all notes (.leanote)'
			},
			'zh-cn': {
				'backupAll': '备份全部笔记',
				'restoreAll': '恢复全部备份',
				'exportAllLeanote': '导出全部笔记 (.leanote)',
				'importAllLeanote': '导入全部笔记 (.leanote)'
			},
			'zh-hk': {
				'backupAll': '備份全部筆記',
				'restoreAll': '恢復全部備份',
				'exportAllLeanote': '導出全部筆記 (.leanote)',
				'importAllLeanote': '導入全部筆記 (.leanote)'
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
			Api.addMoreMenu(new gui.MenuItem({
				label: me.getMsg('exportAllLeanote'),
				click: function() {
					setTimeout(function() {
						me.getService().exportLeanoteAll();
					}, 100);
				}
			}));
			Api.addMoreMenu(new gui.MenuItem({
				label: me.getMsg('importAllLeanote'),
				click: function() {
					setTimeout(function() {
						me.getService().importLeanoteAll();
					}, 100);
				}
			}));
		},
		onOpenAfter: function() {},
		onClose: function() {}
	};

	return backup;
});
