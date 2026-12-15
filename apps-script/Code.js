const KEY = '';
const SECRET_PROPERTY = 'CLASSROOM_SYNC_KEY';
const CACHE_TTL = 6 * 60 * 60;
const RETRIES = 3;
const TRANSIENT =
	/quota|rate ?limit|429|5\d\d|internal|backend|unavailable|timeout|timed out|try again/i;

function doGet(e) {
	const params = (e && e.parameter) || {};
	const expected = KEY || PropertiesService.getScriptProperties().getProperty(SECRET_PROPERTY);
	if (!expected || params.key !== expected) return respond({ error: 'unauthorized' }, 401);
	try {
		const since = params.since ? Number(params.since) : 0;
		if (params.ping) return respond(ping());
		if (params.action)
			return respond(
				submissionAction(params.action, params.course, params.work, params.submission)
			);
		if (params.post) return respond(createPost(params.course, params.text));
		if (params.comments) return respond(classComments(params.course, params.work));
		if (params.comment)
			return respond(
				writeClassComment(params.comment, {
					course: params.course,
					work: params.work,
					text: params.text,
					comment: params.commentId,
					parent: params.parent,
					student: params.student
				})
			);
		if (params.course && params.lookup) return respond(lookup(params.course, params.users));
		if (params.course) return respond(courseContent(params.course, since, params.work !== '0'));
		return respond(overview(since));
	} catch (err) {
		return respond({ error: String(err && err.message ? err.message : err) }, 500);
	}
}

function profile() {
	return cached('profile', () => {
		const p = Classroom.UserProfiles.get('me');
		return slimProfile(p);
	});
}

function slimProfile(p) {
	return {
		id: p.id,
		name: p.name && p.name.fullName,
		email: p.emailAddress,
		photoUrl: absolute(p.photoUrl)
	};
}

function ping() {
	const me = profile();
	const page = Classroom.Courses.list({ studentId: 'me', courseStates: ['ACTIVE'], pageSize: 100 });
	return { ok: true, profile: me, courseCount: (page.courses || []).length };
}

function overview(since) {
	const me = profile();
	const courses = paginate(
		(token) =>
			Classroom.Courses.list({
				studentId: 'me',
				courseStates: ['ACTIVE'],
				pageSize: 100,
				pageToken: token
			}),
		'courses'
	);
	const errors = {};
	return {
		profile: me,
		courses: courses.map((c) => {
			const course = {
				id: c.id,
				name: c.name,
				section: c.section,
				descriptionHeading: c.descriptionHeading,
				description: c.description,
				room: c.room,
				ownerId: c.ownerId,
				courseState: c.courseState,
				alternateLink: c.alternateLink,
				calendarId: c.calendarId,
				creationTime: c.creationTime,
				updateTime: c.updateTime
			};
			if (!since) {
				const teachers = attempt(errors, 'teachers:' + c.id, () => listTeachers(c.id));
				if (teachers) course.teachers = teachers;
			}
			return course;
		}),
		errors: errors
	};
}

function listTeachers(courseId) {
	return paginate(
		(token) => Classroom.Courses.Teachers.list(courseId, { pageSize: 100, pageToken: token }),
		'teachers'
	).map((t) => ({
		userId: t.userId,
		name: t.profile && t.profile.name && t.profile.name.fullName,
		email: t.profile && t.profile.emailAddress,
		photoUrl: absolute(t.profile && t.profile.photoUrl)
	}));
}

function lookup(courseId, users) {
	const errors = {};
	const out = { errors: errors };
	const teachers = attempt(errors, 'teachers', () => listTeachers(courseId));
	if (teachers) out.teachers = teachers;
	const topics = attempt(errors, 'topics', () => listTopics(courseId));
	if (topics) out.topics = topics;
	const known = {};
	(teachers || []).forEach((t) => (known[t.userId] = true));
	out.people = String(users || '')
		.split(',')
		.filter((id) => id && !known[id])
		.map((id) => attempt(errors, 'user:' + id, () => slimProfile(Classroom.UserProfiles.get(id))))
		.filter(Boolean)
		.map((p) => ({ userId: p.id, name: p.name, email: p.email, photoUrl: p.photoUrl }));
	return out;
}

function courseContent(courseId, since, wantSubmissions) {
	const partial = since > 0;
	const errors = {};
	const out = { partial: partial, errors: errors };
	const courseWork = attempt(errors, 'courseWork', () =>
		paginateSince(
			(token) =>
				Classroom.Courses.CourseWork.list(courseId, {
					courseWorkStates: ['PUBLISHED'],
					orderBy: 'updateTime desc',
					pageSize: 100,
					pageToken: token
				}),
			'courseWork',
			since
		)
	);
	if (courseWork) out.courseWork = courseWork.map(slimCourseWork);
	const materials = attempt(errors, 'materials', () =>
		paginateSince(
			(token) =>
				Classroom.Courses.CourseWorkMaterials.list(courseId, {
					courseWorkMaterialStates: ['PUBLISHED'],
					orderBy: 'updateTime desc',
					pageSize: 100,
					pageToken: token
				}),
			'courseWorkMaterial',
			since
		)
	);
	if (materials) out.materials = materials.map(slimMaterial);
	const announcements = attempt(errors, 'announcements', () =>
		paginateSince(
			(token) =>
				Classroom.Courses.Announcements.list(courseId, {
					announcementStates: ['PUBLISHED'],
					orderBy: 'updateTime desc',
					pageSize: 100,
					pageToken: token
				}),
			'announcements',
			since
		)
	);
	if (announcements) out.announcements = announcements.map(slimAnnouncement);
	if (!partial) {
		const topics = attempt(errors, 'topics', () => listTopics(courseId));
		if (topics) out.topics = topics;
	}
	if (wantSubmissions || (courseWork && courseWork.length > 0)) {
		const submissions = attempt(errors, 'submissions', () =>
			paginate(
				(token) =>
					Classroom.Courses.CourseWork.StudentSubmissions.list(courseId, '-', {
						userId: 'me',
						pageSize: 100,
						pageToken: token
					}),
				'studentSubmissions'
			)
		);
		if (submissions) out.submissions = submissions.map(slimSubmission);
	}
	return out;
}

function submissionAction(action, courseId, workId, submissionId) {
	if (!courseId || !workId || !submissionId)
		throw new Error('course, work and submission are required');
	const api = Classroom.Courses.CourseWork.StudentSubmissions;
	if (action === 'turnIn') withRetry(() => api.turnIn({}, courseId, workId, submissionId));
	else if (action === 'reclaim') withRetry(() => api.reclaim({}, courseId, workId, submissionId));
	else throw new Error('unknown action ' + action);
	return { submission: slimSubmission(withRetry(() => api.get(courseId, workId, submissionId))) };
}

// ---- stream posts and class comments ---------------------------------------
//
// The Classroom REST API has no comments resource, so both comment reads and
// writes go through the same internal RPCs the web client calls
// (src/lib/server/classroom-web.ts holds the captured payloads), with the
// script owner's OAuth token in place of a browser cookie. A stream post is
// a real REST announcement, which Google permits only where the course
// allows posting; its refusal is passed through unchanged.

const COMMENT_QUERY_RPC = 'sLc6hf';
const COMMENT_WRITE_RPC = 'jOFnxd';
const PROFILE_RPC = 'UG41I';
const COMMENT_MASK = '[1,1,1,1,null,null,[1],1,null,3,[1,null,1]]';

function createPost(courseId, text) {
	if (!courseId || !text) throw new Error('course and text are required');
	const created = Classroom.Courses.Announcements.create(
		{ text: text, state: 'PUBLISHED' },
		courseId
	);
	const announcement = slimAnnouncement(created);
	// The echo may omit the author; fill it so the app can label the post as
	// the signed-in student's own.
	announcement.creatorUserId = announcement.creatorUserId || profile().id;
	return { announcement: announcement };
}

function classComments(courseId, workId) {
	if (!courseId || !workId) throw new Error('course and work are required');
	const args = `[[100,null,1,0],${COMMENT_MASK},[[null,null,[2,3]],[[${workId},[${courseId}]]],null,null,[[2]]]]`;
	const payload = classroomRpc(COMMENT_QUERY_RPC, args, '/u/0/c/' + encodeId(courseId));
	const entries = Array.isArray(payload) && Array.isArray(payload[2]) ? payload[2] : [];
	const comments = entries.map(parseComment).filter(Boolean);
	const authors = fetchProfiles(
		comments.map(function (c) {
			return c.authorId;
		})
	);
	comments.forEach(function (c) {
		if (authors[c.authorId]) c.author = authors[c.authorId];
	});
	return { comments: comments };
}

function writeClassComment(verb, params) {
	if (verb !== 'create' && verb !== 'edit' && verb !== 'delete')
		throw new Error('unknown comment action ' + verb);
	if (!params.course || !params.work) throw new Error('course and work are required');
	if (verb !== 'delete' && !params.text) throw new Error('text is required');
	if (verb !== 'create' && !params.comment) throw new Error('commentId is required');
	const postKey = '[' + params.work + ',[' + params.course + ']]';
	// Key slot 1 is the parent comment: a reply carries it, a new top-level
	// comment leaves it null (parseComment reads the same slot back).
	const key =
		'[' + (params.comment || 'null') + ',' + (params.parent || 'null') + ',' + postKey + ',1]';
	const author = params.student ? '[' + params.student + ']' : 'null';
	const rich = JSON.stringify([
		'edu.rt',
		params.text || '',
		null,
		null,
		[null, escapeHtml(params.text || '')]
	]);
	const proto =
		'[' + key + ',null,null,null,' + author + ',null,null,null,[1],null,null,' + rich + ']';
	// Verb 2 creates, 3 edits (with the trailing "edited" flag), 4 deletes.
	const edited = verb === 'edit' ? ',[true]' : '';
	const args = `[[${{ create: 2, edit: 3, delete: 4 }[verb]}],[[${key},${proto}${edited}]],${COMMENT_MASK}]`;
	const payload = classroomRpc(
		COMMENT_WRITE_RPC,
		args,
		'/u/0/c/' + encodeId(params.course) + '/a/' + encodeId(params.work) + '/details'
	);
	const record = Array.isArray(payload) && Array.isArray(payload[1]) ? payload[1][0] : null;
	const created = parseComment(record);
	if (created && params.student) created.mine = true;
	return { comment: created };
}

/** Classroom paths base64-encode ids, matching the web app (see encodeCourseId). */
function encodeId(id) {
	return Utilities.base64Encode(String(id));
}

function classroomRpc(rpc, args, path) {
	const url =
		'https://classroom.google.com/u/0/_/ClassroomUi/data/batchexecute' +
		'?rpcids=' +
		rpc +
		'&source-path=' +
		encodeURIComponent(path) +
		'&hl=en&soc-app=1&soc-platform=1&soc-device=1&rt=c';
	const response = UrlFetchApp.fetch(url, {
		method: 'post',
		contentType: 'application/x-www-form-urlencoded;charset=UTF-8',
		headers: {
			Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
			'x-same-domain': '1'
		},
		payload: 'f.req=' + encodeURIComponent(JSON.stringify([[[rpc, args, null, 'generic']]])),
		muteHttpExceptions: true
	});
	const status = response.getResponseCode();
	if (status === 401 || status === 403)
		throw new Error('Classroom rejected the script session (' + status + ').');
	if (status !== 200) throw new Error('Classroom responded ' + status);
	return parseRpc(response.getContentText());
}

/** batchexecute replies are `)]}'\n<length>\n<json array>`; take the first payload. */
function parseRpc(text) {
	const start = String(text).indexOf('[');
	if (start < 0) throw new Error('Classroom returned an unexpected reply');
	let entries;
	try {
		entries = JSON.parse(String(text).slice(start));
	} catch (err) {
		throw new Error('Classroom returned an unexpected reply');
	}
	for (let i = 0; i < entries.length; i++) {
		const entry = entries[i];
		if (Array.isArray(entry) && entry[0] === 'wrb.fr' && typeof entry[2] === 'string')
			return JSON.parse(entry[2]);
	}
	throw new Error('Classroom did not answer the request');
}

function parseComment(node) {
	if (!Array.isArray(node) || !Array.isArray(node[0]) || node[0][0] == null) return null;
	const rich = node.filter(function (v) {
		return Array.isArray(v) && v[0] === 'edu.rt';
	})[0];
	const author = Array.isArray(node[4]) ? node[4][0] : undefined;
	const box = rich && rich[4];
	let createdAt;
	for (let i = 1; i < 4; i++) {
		const value = node[i];
		if (typeof value === 'number' && value > 1000000000000) {
			createdAt = value;
			break;
		}
	}
	return {
		id: String(node[0][0]),
		authorId: author != null ? String(author) : '',
		text: rich && typeof rich[1] === 'string' ? rich[1] : '',
		html: Array.isArray(box) && typeof box[1] === 'string' ? box[1] : undefined,
		createdAt: createdAt,
		parentId: node[0][1] != null ? String(node[0][1]) : undefined
	};
}

function fetchProfiles(ids) {
	const unique = ids.filter(function (id, i) {
		return id && ids.indexOf(id) === i;
	});
	const out = {};
	if (!unique.length) return out;
	const list = unique
		.map(function (id) {
			return '[null,[' + id + ']]';
		})
		.join(',');
	const payload = classroomRpc(
		PROFILE_RPC,
		'[[null,null,1,0],[1,1,null,1,null,1,null,null,1,1,1,1,null,null,1],[[null,[' + list + ']]]]',
		'/u/0/h'
	);
	const entries = Array.isArray(payload) && Array.isArray(payload[2]) ? payload[2] : [];
	entries.forEach(function (entry) {
		if (!Array.isArray(entry) || !Array.isArray(entry[0]) || entry[0][0] == null) return;
		const photo = typeof entry[4] === 'string' ? entry[4] : undefined;
		out[String(entry[0][0])] = {
			name: typeof entry[1] === 'string' ? entry[1] : undefined,
			email: typeof entry[2] === 'string' ? entry[2] : undefined,
			photoUrl: photo && photo.indexOf('//') === 0 ? 'https:' + photo : photo
		};
	});
	return out;
}

function escapeHtml(s) {
	return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function listTopics(courseId) {
	return paginate(
		(token) => Classroom.Courses.Topics.list(courseId, { pageSize: 100, pageToken: token }),
		'topic'
	).map((t) => ({
		id: t.topicId,
		name: t.name,
		updateTime: t.updateTime
	}));
}

function slimCourseWork(w) {
	return {
		id: w.id,
		title: w.title,
		description: w.description,
		materials: (w.materials || []).map(slimAttachment),
		state: w.state,
		alternateLink: w.alternateLink,
		creationTime: w.creationTime,
		updateTime: w.updateTime,
		dueDate: w.dueDate,
		dueTime: w.dueTime,
		maxPoints: w.maxPoints,
		workType: w.workType,
		topicId: w.topicId,
		creatorUserId: w.creatorUserId,
		submissionModificationMode: w.submissionModificationMode
	};
}

function slimMaterial(m) {
	return {
		id: m.id,
		title: m.title,
		description: m.description,
		materials: (m.materials || []).map(slimAttachment),
		alternateLink: m.alternateLink,
		creationTime: m.creationTime,
		updateTime: m.updateTime,
		topicId: m.topicId,
		creatorUserId: m.creatorUserId
	};
}

function slimAnnouncement(a) {
	return {
		id: a.id,
		text: a.text,
		materials: (a.materials || []).map(slimAttachment),
		alternateLink: a.alternateLink,
		creationTime: a.creationTime,
		updateTime: a.updateTime,
		creatorUserId: a.creatorUserId
	};
}

function slimSubmission(s) {
	const attachments = ((s.assignmentSubmission && s.assignmentSubmission.attachments) || []).map(
		slimAttachment
	);
	return {
		id: s.id,
		courseWorkId: s.courseWorkId,
		state: s.state,
		late: !!s.late,
		draftGrade: s.draftGrade,
		assignedGrade: s.assignedGrade,
		alternateLink: s.alternateLink,
		courseWorkType: s.courseWorkType,
		creationTime: s.creationTime,
		updateTime: s.updateTime,
		attachments: attachments
	};
}

function slimAttachment(m) {
	if (m.driveFile) {
		const f = m.driveFile.driveFile || m.driveFile;
		return {
			type: 'drive',
			title: f.title,
			url: f.alternateLink,
			thumbnailUrl: f.thumbnailUrl,
			shareMode: m.driveFile.shareMode
		};
	}
	if (m.youtubeVideo)
		return {
			type: 'youtube',
			title: m.youtubeVideo.title,
			url: m.youtubeVideo.alternateLink,
			thumbnailUrl: m.youtubeVideo.thumbnailUrl
		};
	if (m.link)
		return {
			type: 'link',
			title: m.link.title,
			url: m.link.url,
			thumbnailUrl: m.link.thumbnailUrl
		};
	if (m.form)
		return {
			type: 'form',
			title: m.form.title,
			url: m.form.formUrl,
			thumbnailUrl: m.form.thumbnailUrl
		};
	return { type: 'unknown', title: '', url: '' };
}

function attempt(errors, key, compute) {
	try {
		return compute();
	} catch (err) {
		errors[key] = String(err && err.message ? err.message : err);
		return undefined;
	}
}

function withRetry(fn) {
	let delay = 1000;
	for (let i = 0; ; i++) {
		try {
			return fn();
		} catch (err) {
			const message = String(err && err.message ? err.message : err);
			if (i >= RETRIES - 1 || !TRANSIENT.test(message)) throw err;
			Utilities.sleep(delay);
			delay *= 2;
		}
	}
}

function paginate(fetchPage, key) {
	const out = [];
	let token;
	do {
		const page = withRetry(() => fetchPage(token)) || {};
		if (page[key]) Array.prototype.push.apply(out, page[key]);
		token = page.nextPageToken;
	} while (token);
	return out;
}

function paginateSince(fetchPage, key, since) {
	if (!since) return paginate(fetchPage, key);
	const out = [];
	let token;
	do {
		const page = withRetry(() => fetchPage(token)) || {};
		const items = page[key] || [];
		let stop = false;
		for (let i = 0; i < items.length; i++) {
			if (Date.parse(items[i].updateTime) < since) {
				stop = true;
				break;
			}
			out.push(items[i]);
		}
		if (stop) break;
		token = page.nextPageToken;
	} while (token);
	return out;
}

function cached(key, compute) {
	const cache = CacheService.getScriptCache();
	try {
		const hit = cache.get(key);
		if (hit) return JSON.parse(hit);
	} catch (err) {}
	const value = compute();
	const empty = value == null || (Array.isArray(value) && value.length === 0);
	if (!empty) {
		try {
			cache.put(key, JSON.stringify(value), CACHE_TTL);
		} catch (err) {}
	}
	return value;
}

function absolute(url) {
	if (!url) return undefined;
	return url.startsWith('//') ? 'https:' + url : url;
}

function respond(body, status) {
	const out = ContentService.createTextOutput(
		JSON.stringify(status ? Object.assign({ status: status }, body) : body)
	);
	out.setMimeType(ContentService.MimeType.JSON);
	return out;
}

function setSecret() {
	const key = Utilities.getUuid().replace(/-/g, '');
	PropertiesService.getScriptProperties().setProperty(SECRET_PROPERTY, key);
	Logger.log('APPS_SCRIPT_KEY=' + key);
}
