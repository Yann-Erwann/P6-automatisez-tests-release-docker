package fr.oc.devops.backend.controllers;

import fr.oc.devops.backend.NotionsApi;
import fr.oc.devops.backend.models.NewNotion;
import fr.oc.devops.backend.models.Notion;
import fr.oc.devops.backend.services.NotionService;
import org.modelmapper.ModelMapper;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
public class NotionController implements NotionsApi {

    private final NotionService service;
    private final ModelMapper mapper;

    public NotionController(NotionService service, ModelMapper mapper) {
        this.service = service;
        this.mapper = mapper;
    }

    @Override
    public ResponseEntity<Notion> createNotion(NewNotion newNotion) {

        Notion result = service.create(mapper.map(newNotion, Notion.class));

        return ResponseEntity.ok(result);
    }

    @Override
    public ResponseEntity<List<Notion>> listNotions() {

        List<Notion> result = service.getAll();

        return ResponseEntity.ok(result);
    }
}
