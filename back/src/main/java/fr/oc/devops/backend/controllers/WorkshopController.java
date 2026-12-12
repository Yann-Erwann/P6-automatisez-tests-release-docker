package fr.oc.devops.backend.controllers;

import fr.oc.devops.backend.WorkshopsApi;
import fr.oc.devops.backend.models.NewWorkshop;
import fr.oc.devops.backend.models.Workshop;
import fr.oc.devops.backend.services.WorkshopService;
import org.jspecify.annotations.Nullable;
import org.modelmapper.ModelMapper;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
public class WorkshopController implements WorkshopsApi {

    private final WorkshopService service;
    private final ModelMapper mapper;

    public WorkshopController(WorkshopService service, ModelMapper mapper) {
        this.service = service;
        this.mapper = mapper;
    }

    @Override
    public ResponseEntity<Workshop> createWorkshops(NewWorkshop newWorkshop) {

        Workshop result = service.create(mapper.map(newWorkshop, Workshop.class));

        return ResponseEntity.ok(result);
    }

    @Override
    public ResponseEntity<List<Workshop>> listWorkshops(@Nullable Integer limit) {

        List<Workshop> result = service.getAll();

        return ResponseEntity.ok(result);
    }

    @Override
    public ResponseEntity<Workshop> showWorkshopById(Integer workshopId) {

        Workshop result = service.getById(workshopId);

        return ResponseEntity.ok(result);
    }
}
